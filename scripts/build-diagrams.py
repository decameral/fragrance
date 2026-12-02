"""Build editable coursework diagrams and matching PNGs (Python + Pillow).

Run from any directory. No database connection or application dependencies needed.
"""
from pathlib import Path
import sys
sys.dont_write_bytecode = True
import heapq
import math
import xml.etree.ElementTree as E
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'docs/diagrams'
OUT.mkdir(parents=True, exist_ok=True)
FONT = Path('C:/Windows/Fonts/arial.ttf')
if not FONT.exists():
    FONT = Path('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf')


def font(size):
    return ImageFont.truetype(str(FONT), size)


class Page:
    def __init__(self, name, width, height):
        self.name, self.w, self.h = name, width, height
        self.nodes, self.edges, self.labels = {}, [], []
        self.used = set()
        self.ports_used = set()

    def node(self, key, title, x, y, w, h, kind='rect', rows=None, fs=16, underline=False, row_height=24):
        assert key not in self.nodes
        self.nodes[key] = dict(id=key, title=title, x=x, y=y, w=w, h=h,
                               kind=kind, rows=rows, fs=fs, underline=underline, row_height=row_height)
        return key

    def box(self, key, title, rows, x, y, w=320, fs=16, row_height=24):
        header = 36 if row_height==24 else row_height+12
        h = math.ceil((header+4+row_height*sum(row.count('\n')+1 for row in rows)) / 10) * 10
        return self.node(key, title, x, y, w, h, rows=rows, fs=fs, row_height=row_height)

    def label(self, text, x, y, size=14):
        self.labels.append((text, x, y, size))

    def route(self, a, b):
        # Grid routing keeps connectors outside boxes; used segments cost more.
        def ports(n):
            x,y,w,h = (n[k] for k in ('x','y','w','h'))
            candidates = [(x,y+v) for v in range(30,h-19,30)] + [(x+w,y+v) for v in range(30,h-19,30)] + [(x+v,y) for v in range(30,w-19,30)] + [(x+v,y+h) for v in range(30,w-19,30)]
            return [p for p in candidates if all(math.dist(p,q)>=30 for q in self.ports_used)]
        pairs=sorted(((math.dist(p,q),p,q) for p in ports(self.nodes[a]) for q in ports(self.nodes[b])))
        blocked=set()
        for n in self.nodes.values():
            if n['kind'] in ('frame','text'): continue
            for x in range(int(n['x'])+10,int(n['x']+n['w']),10):
                for y in range(int(n['y'])+10,int(n['y']+n['h']),10): blocked.add((x,y))
        for _,start,end in pairs:
            todo=[(0,0,start,None)]; costs={(start,None):0}; prev={}; last=None
            while todo:
                _,cost,p,d=heapq.heappop(todo)
                if cost != costs.get((p,d)): continue
                if p==end: last=(p,d);break
                for nd,(dx,dy) in enumerate(((10,0),(0,10),(-10,0),(0,-10))):
                    q=(p[0]+dx,p[1]+dy)
                    if not (20<=q[0]<=self.w-20 and 20<=q[1]<=self.h-40) or q in blocked: continue
                    # Do not run along a node border, except while entering/leaving.
                    if q not in (start,end) and any(n['kind'] not in ('frame','text') and n['x']<=q[0]<=n['x']+n['w'] and n['y']<=q[1]<=n['y']+n['h'] for n in self.nodes.values()): continue
                    nc=cost+10+(18 if d is not None and d!=nd else 0)+(90 if q in self.used else 0)
                    state=(q,nd)
                    if nc<costs.get(state,10**12):
                        costs[state]=nc;prev[state]=(p,d)
                        heapq.heappush(todo,(nc+abs(q[0]-end[0])+abs(q[1]-end[1]),nc,q,nd))
            if last:
                points=[]
                while last in prev: points.append(last[0]);last=prev[last]
                points.append(start);points.reverse();self.used.update(points[2:-2]);self.ports_used.update((start,end))
                short=[points[0]]
                for i in range(1,len(points)-1):
                    if (points[i][0]-points[i-1][0],points[i][1]-points[i-1][1]) != (points[i+1][0]-points[i][0],points[i+1][1]-points[i][1]): short.append(points[i])
                return short+[points[-1]]
        raise AssertionError(('No route',a,b))

    def edge(self,a,b,points=None,kind='line',label='',multiplicity=None):
        points=points or self.route(a,b)
        self.edges.append(dict(a=a,b=b,pts=points,kind=kind,label=label,multi=multiplicity))

    def output(self, filename):
        mx=E.Element('mxfile',host='app.diagrams.net')
        di=E.SubElement(mx,'diagram',id=filename,name=self.name)
        m=E.SubElement(di,'mxGraphModel',page='1',pageScale='1',pageWidth=str(self.w),pageHeight=str(self.h),grid='1',gridSize='10',background='#ffffff')
        root=E.SubElement(m,'root');E.SubElement(root,'mxCell',id='0');E.SubElement(root,'mxCell',id='1',parent='0')
        im=Image.new('RGB',(self.w,self.h),'white');d=ImageDraw.Draw(im)

        def cell(key,text,x,y,w,h,style,parent='1'):
            c=E.SubElement(root,'mxCell',id=key,value=text,vertex='1',parent=parent,style=style+'fontFamily=Arial;fontColor=#000000;')
            E.SubElement(c,'mxGeometry',x=str(x),y=str(y),width=str(w),height=str(h),attrib={'as':'geometry'})

        def text(key,txt,x,y,w,h,fs=16,align='center',underline=False,parent='1',absolute=None):
            cell(key,txt,x,y,w,h,f'text;html=0;strokeColor=none;fillColor=none;align={align};verticalAlign=middle;fontSize={fs};fontStyle={4 if underline else 0};',parent)
            ax,ay=absolute or (x,y)
            for i,line in enumerate(txt.split('\n')):
                assert d.textlength(line,font=font(fs)) <= w-4,(filename,txt,w)
                yy=ay+h/2+(i-(len(txt.split('\n'))-1)/2)*(fs+3)
                xx=ax+w/2 if align=='center' else ax+4
                d.text((xx,yy),line,font=font(fs),fill='black',anchor='mm' if align=='center' else 'lm')
                if underline:
                    length=d.textlength(line,font=font(fs));start=xx-length/2 if align=='center' else xx
                    d.line((start,yy+fs/2,start+length,yy+fs/2),fill='black')

        # Frame lies behind the use cases and their connections.
        for n in self.nodes.values():
            if n['kind']=='frame':
                x,y,w,h=(n[k] for k in ('x','y','w','h'))
                cell(n['id'],'',x,y,w,h,'fillColor=none;strokeColor=#000000;')
                d.rectangle((x,y,x+w,y+h),outline='black',width=2)
                text(n['id']+'title',n['title'],x,y+5,w,30,18)
        for i,e in enumerate(self.edges):
            pts=e['pts'];a=self.nodes[e['a']];b=self.nodes[e['b']]
            kind=e['kind']; arrow='open' if kind in ('arrow','dependency') else 'block' if kind=='generalization' else 'none'
            style=f'endArrow={arrow};endFill=0;startArrow=none;strokeColor=#000000;strokeWidth=1.3;rounded=0;html=0;'
            if kind=='dependency':style+='dashed=1;'
            if kind.startswith('crow'):style+=f'startArrow={"ERzeroToOne" if kind=="crow_optional" else "ERone"};endArrow=ERzeroToMany;startFill=0;endFill=0;'
            style+=f'exitX={(pts[0][0]-a["x"])/a["w"]};exitY={(pts[0][1]-a["y"])/a["h"]};entryX={(pts[-1][0]-b["x"])/b["w"]};entryY={(pts[-1][1]-b["y"])/b["h"]};exitPerimeter=0;entryPerimeter=0;'
            c=E.SubElement(root,'mxCell',id=f'e{i}',edge='1',parent='1',source=e['a'],target=e['b'],style=style)
            g=E.SubElement(c,'mxGeometry',relative='1',attrib={'as':'geometry'});arr=E.SubElement(g,'Array',attrib={'as':'points'})
            for x,y in pts[1:-1]:E.SubElement(arr,'mxPoint',x=str(x),y=str(y))
            for p,q in zip(pts,pts[1:]):
                length=math.dist(p,q)
                if kind=='dependency':
                    for k in range(0,int(length),12):d.line([(p[0]+(q[0]-p[0])*min(z/length,1),p[1]+(q[1]-p[1])*min(z/length,1)) for z in (k,k+7)],fill='black',width=2)
                else:d.line([p,q],fill='black',width=2)
            if arrow!='none':
                p,q=pts[-2:];angle=math.atan2(q[1]-p[1],q[0]-p[0]);tri=[q,(q[0]-13*math.cos(angle-.5),q[1]-13*math.sin(angle-.5)),(q[0]-13*math.cos(angle+.5),q[1]-13*math.sin(angle+.5))]
                if arrow=='block':d.polygon(tri,fill='white',outline='black',width=2)
                else:d.line([tri[1],q,tri[2]],fill='black',width=2)
            if kind.startswith('crow'):
                for many,point,inner in [(False,pts[0],pts[1]),(True,pts[-1],pts[-2])]:
                    length=math.dist(point,inner);ux=(inner[0]-point[0])/length;uy=(inner[1]-point[1])/length
                    def q(t,v=0):return point[0]+t*ux-v*uy,point[1]+t*uy+v*ux
                    if many:
                        d.line([q(1,-6),q(12),q(1,6)],fill='black',width=2)
                    else:d.line([q(6,-6),q(6,6)],fill='black',width=2)
                    if many or kind=='crow_optional':
                        x,y=q(20);d.ellipse((x-4,y-4,x+4,y+4),fill='white',outline='black',width=2)
                    else:d.line([q(12,-6),q(12,6)],fill='black',width=2)
            if e['label']:
                p,q=max(zip(pts,pts[1:]),key=lambda v:math.dist(*v));self.label(e['label'],(p[0]+q[0])/2,(p[1]+q[1])/2+ (35 if e['label']=='to_status' and p[0]==q[0] else -35 if e['label']=='from_status' and p[0]==q[0] else -13),13)
            if e['multi']:
                for val,p,q in [(e['multi'][0],pts[0],pts[1]),(e['multi'][1],pts[-1],pts[-2])]:
                    length=math.dist(p,q);x=p[0]+(q[0]-p[0])/length*28;y=p[1]+(q[1]-p[1])/length*28
                    self.label(val,x+(27 if p[0]==q[0] else 0),y+(0 if p[0]==q[0] else 14),13)
        for n in self.nodes.values():
            x,y,w,h=(n[k] for k in ('x','y','w','h'));kind=n['kind'];key=n['id'];fs=n['fs']
            if kind=='frame':continue
            shape={'oval':'ellipse','diamond':'rhombus','actor':'umlActor','terminal':'ellipse','text':'text','junction':'ellipse'}.get(kind,'rectangle')
            style=f'shape={shape};html=0;fillColor=#ffffff;strokeColor=#000000;fontSize={fs};'
            if kind=='state':style+='rounded=1;arcSize=20;'
            cell(key,'',x,y,w,h,style)
            if kind=='junction':
                root[-1].set('style',style+'fillColor=#000000;')
                d.ellipse((x,y,x+w,y+h),fill='black',outline='black')
            elif kind in ('oval','terminal'):d.ellipse((x,y,x+w,y+h),fill='white',outline='black',width=2)
            elif kind=='diamond':d.polygon([(x+w/2,y),(x+w,y+h/2),(x+w/2,y+h),(x,y+h/2)],fill='white',outline='black',width=2)
            elif kind=='state':d.rounded_rectangle((x,y,x+w,y+h),radius=20,fill='white',outline='black',width=2)
            elif kind=='actor':
                cx=x+w/2;d.ellipse((cx-12,y,cx+12,y+24),outline='black',width=2);d.line([(cx,y+24),(cx,y+65)],fill='black',width=2);d.line([(cx-26,y+40),(cx+26,y+40)],fill='black',width=2);d.line([(cx-24,y+90),(cx,y+65),(cx+24,y+90)],fill='black',width=2)
            elif kind!='text':d.rectangle((x,y,x+w,y+h),fill='white',outline='black',width=2)
            if kind=='component':
                for suffix,ix,iy,iw,ih in [('icon',w-29,8,19,22),('tab1',w-35,12,11,5),('tab2',w-35,21,11,5)]:
                    cell(key+suffix,'',ix,iy,iw,ih,'shape=rectangle;fillColor=#ffffff;strokeColor=#000000;',key)
                    d.rectangle((x+ix,y+iy,x+ix+iw,y+iy+ih),fill='white',outline='black',width=1)
            if n['rows'] is not None:
                row_height=n['row_height'];header=36 if row_height==24 else row_height+12
                text(key+'title',n['title'],0,0,w,header,fs,parent=key,absolute=(x,y))
                d.line((x,y+header,x+w,y+header),fill='black')
                cell(key+'sep','',0,header,w,0,'shape=line;strokeColor=#000000;',key)
                yy=header+4
                for j,row in enumerate(n['rows']):
                    height=row_height*(row.count('\n')+1)
                    if row=='':
                        offset=10 if row_height==24 else row_height/2
                        d.line((x,y+yy+offset,x+w,y+yy+offset),fill='black');cell(key+f'sep{j}','',0,yy+offset,w,0,'shape=line;strokeColor=#000000;',key)
                    else:text(key+f'r{j}',row,5,yy,w-10,height,fs,'left',underline=j in n.get('underline_rows',[]),parent=key,absolute=(x+5,y+yy))
                    yy+=height
            elif kind=='actor':
                label_width=max(w+60,d.textlength(n['title'],font=font(fs))+16)
                text(key+'title',n['title'],(w-label_width)/2,h+4,label_width,30,fs,parent=key,absolute=(x+(w-label_width)/2,y+h+4))
            else:text(key+'title',n['title'],2,0,w-4,h,fs,underline=n['underline'],parent=key,absolute=(x+2,y))
        for i,(txt,x,y,fs) in enumerate(self.labels):
            w=d.textlength(txt,font=font(fs))+12;h=fs+6
            d.rectangle((x-w/2,y-h/2,x+w/2,y+h/2),fill='white')
            cell(f'labelbg{i}','',x-w/2,y-h/2,w,h,'strokeColor=none;fillColor=#ffffff;')
            text(f'label{i}',txt,x-w/2,y-h/2,w,h,fs)
        # Geometric and XML checks include every node and connector endpoint.
        for n in self.nodes.values():
            assert n['x']>=0 and n['y']>=0 and n['x']+n['w']<=self.w and n['y']+n['h']<=self.h,n
        ids=[c.get('id') for c in root];assert len(ids)==len(set(ids))
        for e in self.edges:
            for p,q in zip(e['pts'],e['pts'][1:]):
                for n in self.nodes.values():
                    if n['id'] in (e['a'],e['b']) or n['kind'] in ('frame','text'):continue
                    for t in range(1,100):
                        x=p[0]+(q[0]-p[0])*t/100;y=p[1]+(q[1]-p[1])*t/100
                        assert not(n['x']+1<x<n['x']+n['w']-1 and n['y']+1<y<n['y']+n['h']-1),(filename,e['a'],e['b'],n['id'])
        E.indent(mx);E.ElementTree(mx).write(OUT/(filename+'.drawio'),encoding='utf-8',xml_declaration=True)
        im.save(OUT/(filename+'.png'))
        return di


if __name__ == '__main__':
    from coursework_diagrams import build
    build()
