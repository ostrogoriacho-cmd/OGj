import {printFonts} from './paperFonts';

type Face={data:string;name:string;box:number[];a:number;d:number;cap:number;chars:Record<number,number[]>};
const faces:Face[]=printFonts;
const encoder=new TextEncoder();
const num=(n:number)=>String(Math.round(n*100)/100);
const ref=(id:number)=>id+' 0 R';
const hex=(n:number)=>n.toString(16).padStart(4,'0');
const bytes=(url:string)=>Uint8Array.from(atob(url.slice(url.indexOf(',')+1)),c=>c.charCodeAt(0));
const unit=(char:string,bold:boolean)=>faces[bold?1:0].chars[char.codePointAt(0)!];
const ink='0.07 0.1 0.13';
const accent='0.63 0.15 0.09';
export function width(text:string,size:number,bold=false){
  let total=0;
  for(const c of text)total+=unit(c,bold)?.[1]??1000;
  return total*size/1000;
}
export function split(text:string,max:number,size:number,bold=false){
  const result:string[]=[];
  for(const line of text.replace(/\r/g,'').split('\n')){
    let prefix='';
    for(const word of line.trim().split(/\s+/)){
      const full=prefix?prefix+' '+word:word;
      if(width(full,size,bold)<=max){prefix=full;continue;}
      if(prefix){result.push(prefix);prefix='';}
      for(const c of word){
        if(prefix&&width(prefix+c,size,bold)>max){result.push(prefix);prefix='';}
        prefix+=c;
      }
    }
    result.push(prefix);
  }
  return result;
}

// The PDF uses local embedded TrueType fonts, explicit glyph IDs and a Unicode
// map. No network service, system print settings, or timestamp is involved.
export class PaperFile {
  private objects:Uint8Array[][]=[];
  private sheets:string[][]=[];
  private images:string[]=[];
  private maps=[new Map<number,number>(),new Map<number,number>()];
  readonly w:number;
  readonly h:number;
  constructor(landscape:boolean){
    this.w=landscape?841.89:595.28;
    this.h=landscape?595.28:841.89;
  }
  private object(text:string,data?:Uint8Array){
    const id=this.objects.length+1;
    const start=encoder.encode(id+' 0 obj\n'+text+(data?'\nstream\n':''));
    const end=encoder.encode((data?'\nendstream':'')+'\nendobj\n');
    this.objects.push(data?[start,data,end]:[start,end]);
    return id;
  }
  private stream(text:string,data:Uint8Array){
    return this.object('<< /Length '+data.length+' '+text+' >>',data);
  }
  private face(bold:number){
    const {name,data,a,d,cap,box}=faces[bold];
    const raw=bytes(data);
    const font=ref(this.stream('/Length1 '+raw.length,raw));
    const descriptor=ref(this.object('<< /Type /FontDescriptor /FontName /'+name+
      ' /Flags 32 /FontBBox ['+box.join(' ')+'] /ItalicAngle 0 /Ascent '+a+' /Descent '+d+
      ' /CapHeight '+cap+' /StemV '+(bold?125:80)+' /FontFile2 '+font+' >>'));
    const entries=[...this.maps[bold]].sort((a,b)=>a[0]-b[0]);
    const widths=entries.map(([id,c])=>id+' ['+faces[bold].chars[c][1]+']').join(' ');
    const cid=ref(this.object('<< /Type /Font /Subtype /CIDFontType2 /BaseFont /'+name+
      ' /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor '+descriptor+
      ' /CIDToGIDMap /Identity /W ['+widths+'] >>'));
    const cmap=['/CIDInit /ProcSet findresource begin','12 dict begin','begincmap',
      '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def',
      '/CMapName /OGUnicode'+bold+' def','/CMapType 2 def','1 begincodespacerange','<0000> <FFFF>','endcodespacerange'];
    for(let i=0;i<entries.length;i+=90){
      const group=entries.slice(i,i+90);
      cmap.push(group.length+' beginbfchar',...group.map(([id,c])=>'<'+hex(id)+'> <'+hex(c)+'>'),'endbfchar');
    }
    cmap.push('endcmap','CMapName currentdict /CMap defineresource pop','end','end');
    const unicode=ref(this.stream('',encoder.encode(cmap.join('\n'))));
    return this.object('<< /Type /Font /Subtype /Type0 /BaseFont /'+name+' /Encoding /Identity-H /DescendantFonts ['+cid+'] /ToUnicode '+unicode+' >>');
  }
  newPage(){this.sheets.push([]);}
  private draw(code:string){this.sheets[this.sheets.length-1].push(code);}
  line(x:number,y:number,x2:number,y2:number,color='0.35 0.39 0.42',weight=0.56){
    this.draw(color+' RG '+num(weight)+' w '+num(x)+' '+num(this.h-y)+' m '+num(x2)+' '+num(this.h-y2)+' l S');
  }
  fill(x:number,y:number,w:number,h:number){
    this.draw('0.94 0.953 0.96 rg '+num(x)+' '+num(this.h-y-h)+' '+num(w)+' '+num(h)+' re f');
  }
  picture(canvas:HTMLCanvasElement){
    const id=ref(this.stream('/Type /XObject /Subtype /Image /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Width '+
      canvas.width+' /Height '+canvas.height,bytes(canvas.toDataURL('image/jpeg',0.96))));
    const key='Im'+this.images.length;
    this.images.push('/'+key+' '+id);
    return key;
  }
  image(name:string,x:number,y:number,w:number,h:number){
    this.draw('q '+num(w)+' 0 0 '+num(h)+' '+num(x)+' '+num(this.h-y-h)+' cm /'+name+' Do Q');
  }
  text(s:string,x:number,y:number,size:number,bold=false,align:'left'|'right'|'center'='left',red=false){
    if(!s.trim())return;
    const w=width(s,size,bold);
    const left=align==='left'?x:align==='right'?x-w:x-w/2;
    const i=bold?1:0;
    let encoded='';
    for(const char of s){
      const id=unit(char,bold)?.[0];
      if(!id){
        // A custom field may contain characters outside Liberation Sans.
        // Keep the text for assistive readers and use the browser's fallback font.
        const canvas=document.createElement('canvas');
        const h=size*1.35;
        canvas.width=Math.ceil(4*w);canvas.height=Math.ceil(4*h);
        const ctx=canvas.getContext('2d')!;
        ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);
        ctx.fillStyle=red?'#a12718':'#12191f';
        ctx.font=(bold?'bold ':'')+(size*4)+'px Arial, sans-serif';
        ctx.fillText(s,0,size*4,canvas.width);
        this.draw('/Span << /ActualText <feff'+s.split('').map(c=>hex(c.charCodeAt(0))).join('')+'> >> BDC');
        this.image(this.picture(canvas),left,y-size,w,h);
        this.draw('EMC');
        return;
      }
      this.maps[i].set(id,char.codePointAt(0)!);
      encoded+=hex(id);
    }
    this.draw('BT /F'+i+' '+size+' Tf '+(red?accent:ink)+' rg 1 0 0 1 '+num(left)+' '+num(this.h-y)+' Tm <'+encoded+'> Tj ET');
  }
  finish(){
    const resources='<< /Font << /F0 '+ref(this.face(0))+' /F1 '+ref(this.face(1))+' >> /XObject << '+this.images.join(' ')+' >> >>';
    const contents=this.sheets.map(lines=>ref(this.stream('',encoder.encode(lines.join('\n')))));
    const rootPages=this.objects.length+1;
    const children=contents.map((_,i)=>ref(rootPages+1+i));
    this.object('<< /Type /Pages /Count '+children.length+' /Kids ['+children.join(' ')+'] >>');
    for(const content of contents)this.object('<< /Type /Page /Parent '+ref(rootPages)+' /Resources '+resources+
      ' /MediaBox [0 0 '+this.w+' '+this.h+'] /Contents '+content+' >>');
    const root=this.object('<< /Type /Catalog /Pages '+ref(rootPages)+' /Lang (ru-RU) >>');
    const header=encoder.encode('%PDF-1.6\n%âãÏÓ\n');
    const index=['xref','0 '+(this.objects.length+1),'0000000000 65535 f '];
    let offset=header.length;
    for(const pieces of this.objects){
      index.push(String(offset).padStart(10,'0')+' 00000 n ');
      for(const piece of pieces)offset+=piece.length;
    }
    index.push('trailer','<< /Root '+ref(root)+' /Size '+(this.objects.length+1)+' >>','startxref',String(offset),'%%EOF','');
    return new Blob([header,...this.objects.flat().map(part=>part.buffer as ArrayBuffer),index.join('\n')],{type:'application/pdf'});
  }
}
