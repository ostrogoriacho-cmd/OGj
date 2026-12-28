import {PaperFile,split} from './paperFile';

// Read only the displayed printing sheet. In particular there is no access
// to Entry.history, sensor receipts, account details or a browser URL.
export async function downloadPdf(sheet:HTMLElement){
  const landscape=sheet.classList.contains('landscape');
  const file=new PaperFile(landscape);
  const margin=31.18,right=file.w-margin,bottom=file.h-margin,inner=right-margin;
  const title=sheet.querySelector('h1')!.textContent||'Журнал';
  const brand=sheet.querySelector('header strong')?.textContent||'';
  const code=sheet.querySelector('header span')?.textContent||'ХАССП';
  const [site,dates]=Array.from(sheet.querySelectorAll('.paperMeta>div'),el=>el.textContent||'');
  const signature=sheet.querySelector('.paperSign')?.textContent?.trim()||'';
  const logo=sheet.querySelector('header img') as HTMLImageElement|null;
  let picture:undefined|{key:string;w:number;h:number};
  if(logo){
    if(!/^data:image\/(png|jpeg|webp);base64,/.test(logo.src))throw Error('logo');
    await logo.decode();
    const scale=Math.min(116/logo.naturalWidth,36/logo.naturalHeight);
    const w=logo.naturalWidth*scale,h=logo.naturalHeight*scale;
    const canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.ceil(w*4));canvas.height=Math.max(1,Math.ceil(h*4));
    const ctx=canvas.getContext('2d')!;
    ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(logo,0,0,canvas.width,canvas.height);
    picture={key:file.picture(canvas),w,h};
  }
  let y=margin,top=margin;
  const page=()=>{
    file.newPage();y=margin;
    const markHeight=Math.max(picture?.h||0,14);
    if(picture)file.image(picture.key,margin,y,picture.w,picture.h);
    else if(brand)file.text(brand,margin,y+11,12.5,true,'left',true);
    file.text(code,right,y+markHeight/2+3.4,9.5,false,'right',true);
    y+=markHeight+5;
    file.line(margin,y,right,y,'0.63 0.15 0.09',1);y+=10;
    for(const l of split(title,inner,15,true)){
      file.text(l,margin,y+12,15,true);
      y+=18;
    }
    y+=4;
    const left=split(site,inner-174,9.5),period=split(dates,166,9.5);
    for(let i=0;i<Math.max(left.length,period.length);i++){
      if(left[i])file.text(left[i],margin,y+8,9.5);
      if(period[i])file.text(period[i],right,y+8,9.5,false,'right');
      y+=12;
    }
    top=y+=10;
  };
  page();
  const parts=sheet.querySelectorAll<HTMLElement>('.paperPart');
  for(const [index,part] of [...parts].entries()){
    const last=index===parts.length-1;
    const table=part.querySelector('table')!;
    const cols=Array.from(table.tHead!.rows[0].cells);
    const caption=part.parentElement?.querySelector('h2')?.textContent;
    const label=part.querySelector('p')?.textContent;
    const widths=cols.map((cell,i)=>!i?22.5:cell.style.width.endsWith('mm')?parseFloat(cell.style.width)*72/25.4:0);
    const free=widths.filter(w=>!w).length;
    const widthLeft=inner-widths.reduce((sum,w)=>sum+w,0);
    for(let i=1;i<widths.length;i++){
      if(widthLeft<free*42||!free)widths[i]=(inner-widths[0])/(cols.length-1);
      else if(!widths[i])widths[i]=widthLeft/free;
    }
    const headings=cols.map((c,i)=>split(c.textContent||'',widths[i]-6,8.5,true));
    const lead=10.6;
    const pad=7;
    const depth=(row:string[][])=>Math.max(...row.map(cell=>cell.length));
    const height=(row:string[][])=>Math.max(22,depth(row)*lead+pad);
    const titleSpace=(caption?16:0)+(label?13:0)+height(headings);
    const drawRow=(row:string[][],head=false)=>{
      let x=margin;
      const h=height(row);
      if(head)file.fill(margin,y,inner,h);
      file.line(margin,y,right,y);
      for(const [i,lines] of row.entries()){
        const w=row.length===1?inner:widths[i];
        file.line(x,y,x,y+h);
        const first=y+(h-(lines.length-1)*lead)/2+3;
        for(const [line,t] of lines.entries())file.text(t,x+w/2,first+line*lead,head?8.5:8.8,head,'center');
        x+=w;
      }
      file.line(right,y,right,y+h);
      file.line(margin,y+h,right,y+h);
      y+=h;
    };
    const head=()=>{
      if(caption){file.text(caption,margin,y+9,10.5,true);y+=16;}
      if(label){file.text(label,margin,y+8,8.5);y+=13;}
      drawRow(headings,true);
    };
    const rows=table.tBodies[0].rows;
    const rowData=(r:HTMLTableRowElement)=>Array.from(r.cells,(cell,i)=>
      split(cell.textContent||'',(cell.colSpan>1?inner:widths[i])-6,8.8));
    const more=()=>{page();head();};
    const sign=last&&signature?19+12*split(signature,inner,10).length:0;
    const minRow=rows.length?Math.min(height(rowData(rows[0])),80):0;
    if(y>top&&y+titleSpace+minRow>bottom)page();
    head();
    for(let ix=0;ix<rows.length;ix++){
      let row=rowData(rows[ix]);
      const number=row[0];
      const tail=ix===rows.length-1?sign:0;
      if(y>top+titleSpace+.1&&height(row)+tail>bottom-y)more();
      while(height(row)>bottom-y+.01){
        const take=Math.floor((bottom-y-pad)/lead);
        if(take<1)throw Error('page');
        drawRow(row.map(cell=>cell.slice(0,take)));
        row=row.map((cell,i)=>i===0?number:cell.slice(take));
        more();
      }
      drawRow(row);
    }
    y+=11;
  }
  if(signature){
    const lines=split(signature,inner,10);
    if(y+8+12*lines.length>bottom)page();
    y+=8;
    for(const s of lines){file.text(s,margin,y+9,10);y+=12;}
  }
  const link=document.createElement('a');
  link.href=URL.createObjectURL(file.finish());
  link.download=(title+' — '+site.replace(/^Точка\s*/, '').split(',')[0])
    .replace(/[\\/:*?"<>|\x00-\x1f]/g,' ').slice(0,140).trim()+'.pdf';
  document.body.append(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(link.href),60000);
}
