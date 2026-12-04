(() => {
 'use strict';

 function mText(value){
  return '"'+String(value).replaceAll('#(', '#(#)(').replaceAll('"','""')
   .replaceAll('\r','#(cr)').replaceAll('\n','#(lf)').replaceAll('\t','#(tab)')+'"';
 }

 function buildFormula({endpoint,accessKey,apiKey,columns}){
  const url=new URL(endpoint);
  if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash||url.pathname==='/'){
   throw new Error('Invalid workbook refresh endpoint');
  }
  if(!/^[A-Za-z0-9_-]{43}$/.test(accessKey))throw new Error('Invalid workbook access key');
  if(!isPublicProjectKey(apiKey))throw new Error('ตั้งค่า Supabase publishable key หรือ anon key ก่อนดาวน์โหลด Excel');
  if(!columns.length||new Set(columns.map(([key])=>key)).size!==columns.length||
     new Set(columns.map(([,label])=>label)).size!==columns.length)throw new Error('Invalid workbook columns');
  const fields='{'+columns.map(([key])=>mText(key)).join(', ')+'}';
  const names='{'+columns.map(([key,label])=>'{'+mText(key)+', '+mText(label)+'}').join(', ')+'}';
  return `let
    ReadPage = (Cursor as nullable text, AsOf as nullable text) as record =>
        let
            Parameters = if Cursor = null then [] else [p_after = Cursor, p_as_of = AsOf],
            Response = Json.Document(Web.Contents(${mText(url.origin)}, [
                RelativePath = ${mText(url.pathname.slice(1))},
                Query = Parameters,
                Headers = [Accept = "application/json", apikey = ${mText(apiKey)}, #"X-Workbook-Access" = ${mText(accessKey)}${apiKey.startsWith('sb_publishable_')?'':', Authorization = '+mText('Bearer '+apiKey)}]
            ])),
            Verified = if Response[schema_version] <> 1 or not Value.Is(Response[rows], type list)
                or not Value.Is(Response[has_more], type logical)
                or not Value.Is(Response[as_of], type text)
                then error "Unexpected workbook export response" else Response
        in
            Verified,
    First = ReadPage(null, null),
    Pages = List.Generate(
        () => [Batch = First, Seen = {}],
        each [Batch] <> null,
        each
            let
                Next = [Batch][next_cursor],
                Seen = [Seen],
                More = [Batch][has_more],
                AsOf = [Batch][as_of],
                Page = if not More then null else if not Value.Is(Next, type text) or Next = ""
                    or List.Contains(Seen, Next) or List.IsEmpty([Batch][rows])
                    then error "Workbook export returned an invalid page cursor" else ReadPage(Next, AsOf),
                Verified = if Page <> null and Page[as_of] <> AsOf
                    then error "Workbook export changed while loading" else Page
            in
                [Batch = Verified, Seen = if More then Seen & {Next} else Seen],
        each [Batch][rows]
    ),
    Rows = List.Combine(Pages),
    Fields = ${fields},
    Source = Table.FromRecords(Rows, Fields, MissingField.UseNull),
    BangkokDateTime = (Value as any) as any => if Value = null then null else
        try DateTimeZone.RemoveZone(DateTimeZone.SwitchZone(DateTimeZone.From(Value), 7)) otherwise Value,
    ExcelDates = Table.TransformColumns(Source, {
        {"created_at", BangkokDateTime}, {"returned_at", BangkokDateTime}, {"reviewed_at", BangkokDateTime},
        {"due_date", each if _ = null then null else try Date.FromText(_) otherwise _}
    }),
    Result = Table.RenameColumns(ExcelDates, ${names})
in
    Result`;
 }

 function isPublicProjectKey(key){
  if(/^sb_publishable_[A-Za-z0-9_-]+$/.test(key))return true;
  try{
   return /^[\w-]+\.[\w-]+\.[\w-]+$/.test(key)&&
    JSON.parse(atob(key.split('.')[1].replaceAll('-','+').replaceAll('_','/'))).role==='anon';
  }catch{return false;}
 }

 const main='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
 const relations='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
 const packageRels='http://schemas.openxmlformats.org/package/2006/relationships';
 const contentTypes='http://schemas.openxmlformats.org/package/2006/content-types';
 const sheetMime='application/vnd.openxmlformats-officedocument.spreadsheetml.';
 const xmlHeader='<?xml version="1.0" encoding="UTF-8"?>';
 const queryName='ComplainJobs';
 const escape=value=>String(value).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
 const rel=(id,type,target)=>`<Relationship Id="rId${id}" Type="${relations}/${type}" Target="${target}"/>`;
 const relationshipFile=(type,target)=>`${xmlHeader}<Relationships xmlns="${packageRels}">${rel(1,type,target)}</Relationships>`;
 const typeEntry=(path,mime)=>`<Override PartName="/${path}" ContentType="${mime}"/>`;

 function lengthPrefix(data){
  const result=new Uint8Array(data.length+4);
  new DataView(result.buffer).setUint32(0,data.length,true);
  result.set(data,4);
  return result;
 }
 function concatenate(...parts){
  const bytes=new Uint8Array(parts.reduce((length,part)=>length+part.length,0));
  let offset=0;
  for(const part of parts){bytes.set(part,offset);offset+=part.length;}
  return bytes;
 }
 function toBase64(bytes){
  let text='';
  for(let offset=0;offset<bytes.length;offset+=8192)text+=String.fromCharCode(...bytes.subarray(offset,offset+8192));
  return btoa(text);
 }
 function mashupXml(zip,formula,rowCount,columns){
  const encode=zip.strToU8,version=new Uint8Array(4);
  const parts=zip.zipSync({
   '[Content_Types].xml':encode(`${xmlHeader}<Types xmlns="${contentTypes}"><Default Extension="xml" ContentType="text/xml"/><Default Extension="m" ContentType="application/x-ms-m"/></Types>`),
   'Config/Package.xml':encode(`${xmlHeader}<Package><Version>2.76.5678.581</Version><MinVersion>2.21.0.0</MinVersion><Culture>en-US</Culture></Package>`),
   'Formulas/Section1.m':encode('section Section1;\r\n\r\nshared '+queryName+' = '+formula+';\r\n')
  });
  const permissions=encode(`${xmlHeader}<PermissionList><CanEvaluateFuturePackages>false</CanEvaluateFuturePackages><FirewallEnabled>true</FirewallEnabled></PermissionList>`);
  const item=(type,path,entries)=>`<Item><ItemLocation><ItemType>${type}</ItemType><ItemPath>${path}</ItemPath></ItemLocation><StableEntries>${
   Object.entries(entries).map(([key,value])=>`<Entry Type="${key}" Value="${escape(value)}"/>`).join('')}</StableEntries></Item>`;
  const entries={IsPrivate:'l0',FillEnabled:'l1',FillObjectType:'sTable',FillToDataModelEnabled:'l0',
   NameUpdatedAfterFill:'l0',BufferNextRefresh:'l1',FilledCompleteResultToWorksheet:'l1',
   FillCount:'l'+rowCount,FillTarget:'s'+queryName,FillStatus:'sComplete',ResultType:'sTable',
   FillColumnNames:'s'+JSON.stringify(columns.map(([,label])=>label)),QueryID:'s'+crypto.randomUUID()};
  const metadata=encode(`${xmlHeader}<LocalPackageMetadataFile><Items>${
   item('AllFormulas','',{Relationships:'sAAAAAA=='})}${item('Formula','Section1/'+queryName,entries)}</Items></LocalPackageMetadataFile>`);
  const streams=concatenate(version,lengthPrefix(metadata),lengthPrefix(zip.zipSync({})));
  const mashup=concatenate(version,lengthPrefix(parts),lengthPrefix(permissions),lengthPrefix(streams),lengthPrefix(new Uint8Array()));
  return `${xmlHeader}<DataMashup xmlns="http://schemas.microsoft.com/DataMashup" sqmid="${crypto.randomUUID()}">${toBase64(mashup)}</DataMashup>`;
 }

 function attachToWorkbook({zip,files,formula,columns,lastColumn,rowCount}){
  const {strToU8:encode,strFromU8:decode}=zip;
  const put=(path,content)=>{files[path]=encode(content);};
  const change=(path,before,after)=>put(path,decode(files[path]).replace(before,after));
  const range='A1:'+lastColumn+Math.max(2,rowCount+1);
  const title=index=>escape(columns[index][1]);
  const numbered=render=>columns.map((_,i)=>render(i+1,title(i))).join('');
  put('xl/connections.xml',`${xmlHeader}<connections xmlns="${main}"><connection id="1" keepAlive="1" name="Query - ${queryName}" type="5" refreshedVersion="6" background="0" saveData="1"><dbPr connection="Provider=Microsoft.Mashup.OleDb.1;Data Source=$Workbook$;Location=${queryName};Extended Properties=&quot;&quot;" command="SELECT * FROM [${queryName}]"/></connection></connections>`);
  put('xl/queryTables/queryTable1.xml',`${xmlHeader}<queryTable xmlns="${main}" name="ExternalData_1" connectionId="1" autoFormatId="16" applyNumberFormats="0" applyBorderFormats="0" applyFontFormats="0" applyPatternFormats="0" applyAlignmentFormats="0" applyWidthHeightFormats="0"><queryTableRefresh nextId="${columns.length+1}"><queryTableFields count="${columns.length}">${numbered((n,name)=>`<queryTableField id="${n}" name="${name}" tableColumnId="${n}"/>`)}</queryTableFields></queryTableRefresh></queryTable>`);
  put('xl/tables/table1.xml',`${xmlHeader}<table xmlns="${main}" id="1" name="${queryName}" displayName="${queryName}" ref="${range}" tableType="queryTable" totalsRowShown="0"><autoFilter ref="${range}"/><tableColumns count="${columns.length}">${numbered((n,name)=>`<tableColumn id="${n}" uniqueName="${n}" name="${name}" queryTableFieldId="${n}"/>`)}</tableColumns><tableStyleInfo name="TableStyleMedium2" showFirstColumn="0" showLastColumn="0" showRowStripes="1" showColumnStripes="0"/></table>`);
  put('xl/tables/_rels/table1.xml.rels',relationshipFile('queryTable','../queryTables/queryTable1.xml'));
  put('xl/worksheets/_rels/sheet1.xml.rels',relationshipFile('table','../tables/table1.xml'));
  change('xl/worksheets/sheet1.xml',/<autoFilter[^>]+\/>/, `<tableParts count="1"><tablePart xmlns:r="${relations}" r:id="rId1"/></tableParts>`);
  if(!rowCount){
   change('xl/worksheets/sheet1.xml',/<dimension[^>]+\/>/,`<dimension ref="${range}"/>`);
   change('xl/worksheets/sheet1.xml','</sheetData>','<row r="2"><c r="A2"/></row></sheetData>');
  }
  change('xl/workbook.xml','</sheets>',`</sheets><definedNames><definedName name="ExternalData_1" localSheetId="0" hidden="1">'ข้อมูลใบงาน'!$A$1:$${lastColumn}$${Math.max(2,rowCount+1)}</definedName></definedNames>`);
  change('xl/_rels/workbook.xml.rels','</Relationships>',
   rel(3,'connections','connections.xml')+rel(4,'customXml','../customXml/item1.xml')+'</Relationships>');
  put('customXml/item1.xml',mashupXml(zip,formula,rowCount,columns));
  put('customXml/itemProps1.xml',`${xmlHeader}<ds:datastoreItem xmlns:ds="http://schemas.openxmlformats.org/officeDocument/2006/customXml" ds:itemID="{${crypto.randomUUID().toUpperCase()}}"><ds:schemaRefs><ds:schemaRef ds:uri="http://schemas.microsoft.com/DataMashup"/></ds:schemaRefs></ds:datastoreItem>`);
  put('customXml/_rels/item1.xml.rels',relationshipFile('customXmlProps','itemProps1.xml'));
  change('[Content_Types].xml','</Types>',
   typeEntry('xl/connections.xml',sheetMime+'connections+xml')+
   typeEntry('xl/tables/table1.xml',sheetMime+'table+xml')+
   typeEntry('xl/queryTables/queryTable1.xml',sheetMime+'queryTable+xml')+
   typeEntry('customXml/itemProps1.xml','application/vnd.openxmlformats-officedocument.customXmlProperties+xml')+'</Types>');
 }

 window.QAExcelRefresh=Object.freeze({buildFormula,attachToWorkbook});
})();
