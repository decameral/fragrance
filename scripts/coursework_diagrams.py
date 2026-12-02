"""Current documentation-only diagram builder. No application or DB calls.

Physical DB source is preserved at the user's request, including its original
connector inaccuracies. Logical labels remove physical types, keeping geometry.
Other PNGs use Pillow, not the draw.io editor's export.
"""
from pathlib import Path
import sys
sys.dont_write_bytecode = True
import importlib.util
import copy
import math
import re
import xml.etree.ElementTree as E
from PIL import Image, ImageDraw, ImageFont
from reportlab.pdfgen.canvas import Canvas
from reportlab.lib.utils import ImageReader
from reportlab.lib.pagesizes import A3

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'docs/diagrams'
spec=importlib.util.spec_from_file_location('fragrance_diagram_base',ROOT/'scripts/build-diagrams.py')
base=importlib.util.module_from_spec(spec);spec.loader.exec_module(base)
Page=base.Page
FONT='C:/Windows/Fonts/arial.ttf'
FONT_BOLD='C:/Windows/Fonts/arialbd.ttf'

def fnt(n,bold=False): return ImageFont.truetype(FONT_BOLD if bold else FONT,n)

def schema():
    sql=(ROOT/'db/schema.sql').read_text(encoding='utf8')
    tables={};fks=[]
    for name,body in re.findall(r'CREATE TABLE `(\w+)` \((.*?)\) ENGINE',sql,re.S):
        cols=[]
        for line in body.splitlines():
            m=re.match(r'\s*`(\w+)`\s+([a-z]+(?:\([^)]*\))?)( unsigned)?',line,re.I)
            if m: cols.append(dict(name=m[1],type=m[2].upper()+(' UNSIGNED' if m[3] else ''),nullable='NOT NULL' not in line))
        pk=re.search(r'PRIMARY KEY \((.*?)\)',body)
        keys=re.findall(r'`(\w+)`',pk[1])
        links=re.findall(r'FOREIGN KEY \(`(\w+)`\) REFERENCES `(\w+)` \(`(\w+)`\)',body)
        tables[name]=dict(cols=cols,pk=keys,fk=[x[0] for x in links])
        fks.extend((name,col,parent,ref) for col,parent,ref in links)
    assert len(tables)==15 and len(fks)==21
    return tables,fks

def database_models():
    """Preserve the user's authoritative physical sheet exactly (latest request).

    Logical changes only field values, never geometry, keys or connectors.
    Known source FK-anchor discrepancies are recorded in the review, not hidden
    by inventing different application storage or silently replacing this sheet.
    """
    physical=E.parse(OUT/'physical.drawio').getroot()
    logical=copy.deepcopy(physical)
    logical.find('diagram').set('name','Логическая схема')
    logical.find('diagram').set('id','logical')
    from html import unescape
    pattern=r'\b(?:VARCHAR|CHAR|INT|BIGINT|SMALLINT|DECIMAL|TINYINT|TIMESTAMP|TEXT|JSON)\b(?:\([^)]*\))?(?:\s+UNSIGNED)?(?:\s+NULL)?'
    for c in logical.iter('mxCell'):
        value=c.get('value','')
        chunks=re.split(r'(<[^>]*>)',value)
        for i in range(0,len(chunks),2):chunks[i]=re.sub(pattern,'',unescape(chunks[i]),flags=re.I).rstrip()
        c.set('value',''.join(chunks)) if 'value' in c.attrib else None
    assert not any(re.search(pattern,re.sub('<[^>]*>','',unescape(c.get('value',''))),re.I) for c in logical.iter('mxCell'))
    E.indent(logical);E.ElementTree(logical).write(OUT/'logical.drawio',encoding='utf-8',xml_declaration=True)
    render_source_database(logical,OUT/'logical.png')
    return [logical.find('diagram'),physical.find('diagram')]

def render_source_database(mx,path):
    """Draw the editable source's geometry and table styles with Pillow."""
    from html import unescape
    cells={c.get('id'):c for c in mx.iter('mxCell')}
    def txt(c):return re.sub('<[^>]*>','',unescape(c.get('value',''))).replace('\xa0',' ')
    def st(c):return dict(x.split('=',1) for x in c.get('style','').split(';') if '=' in x)
    def geom(c):
        g=c.find('mxGeometry');return {k:float(g.get(k,0)) for k in ('x','y','width','height')} if g is not None else dict(x=0,y=0,width=0,height=0)
    def pos(c):
        g=geom(c);x,y=g['x'],g['y'];parent=cells.get(c.get('parent'))
        while parent is not None and parent.get('vertex')=='1':
            pg=geom(parent);x+=pg['x'];y+=pg['y'];parent=cells.get(parent.get('parent'))
        return x,y,g['width'],g['height']
    vertices=[c for c in cells.values() if c.get('vertex')=='1']
    x0=min(pos(c)[0] for c in vertices)-35;y0=min(pos(c)[1] for c in vertices)-35
    x1=max(pos(c)[0]+pos(c)[2] for c in vertices)+35;y1=max(pos(c)[1]+pos(c)[3] for c in vertices)+35
    scale=3;im=Image.new('RGB',(int((x1-x0)*scale),int((y1-y0)*scale)),'white');d=ImageDraw.Draw(im)
    def point(x,y):return ((x-x0)*scale,(y-y0)*scale)
    def line(ps):d.line([point(x,y) for x,y in ps],fill='black',width=3)
    for c in cells.values():
        if c.get('edge')!='1' or c.get('source') not in cells or c.get('target') not in cells:continue
        s,t=cells[c.get('source')],cells[c.get('target')];sx,sy,sw,sh=pos(s);tx,ty,tw,th=pos(t);style=st(c)
        ex=float(style.get('exitX','1'));ey=float(style.get('exitY','.5'));ix=float(style.get('entryX','0'));iy=float(style.get('entryY','.5'))
        a=(sx+sw*ex,sy+sh*ey);b=(tx+tw*ix,ty+th*iy)
        g=c.find('mxGeometry');arr=g.find('Array') if g is not None else None
        if arr is not None:
            ps=[a]+[(float(p.get('x')),float(p.get('y'))) for p in arr]+[b]
        else:
            ao=a[0]+(24 if ex>=.5 else -24);bo=b[0]+(24 if ix>=.5 else -24)
            mid=(ao+bo)/2;ps=[a,(ao,a[1]),(mid,a[1]),(mid,b[1]),(bo,b[1]),b]
        line(ps)
        for end,inner in [(ps[-1],ps[-2])]:
            length=math.dist(end,inner)
            if length:
                ux=(inner[0]-end[0])/length;uy=(inner[1]-end[1])/length
                line([(end[0]-uy*5,end[1]+ux*5),(end[0]+ux*10,end[1]+uy*10),(end[0]+uy*5,end[1]-ux*5)])
    for c in vertices:
        x,y,bw,bh=pos(c);s=st(c);value=txt(c)
        if 'shape=table;' in c.get('style',''):
            a=point(x,y);b=point(x+bw,y+bh);d.rectangle((*a,*b),fill='white',outline='black',width=3)
            head=float(s.get('startSize',30));line([(x,y+head),(x+bw,y+head)])
            d.text(point(x+bw/2,y+head/2),value,font=fnt(12*scale,True),anchor='mm',fill='black')
        elif 'shape=tableRow;' in c.get('style',''):
            line([(x,y),(x+bw,y)]);line([(x,y+bh),(x+bw,y+bh)])
        elif value:
            bold=int(s.get('fontStyle','0'))&1;fs=int(s.get('fontSize','12'));align=s.get('align','center')
            if c.get('parent') in cells and 'shape=tableRow;' in cells[c.get('parent')].get('style','') and x>pos(cells[c.get('parent')])[0]:line([(x,y),(x,y+bh)])
            font=fnt(fs*scale,bool(bold));xx=x+6 if align=='left' else x+bw/2;anchor='lm' if align=='left' else 'mm'
            d.text(point(xx,y+bh/2),value,font=font,anchor=anchor,fill='black')
            if int(s.get('fontStyle','0'))&4:
                bb=d.textbbox(point(xx,y+bh/2),value,font=font,anchor=anchor)
                d.line((bb[0],bb[3]+1,bb[2],bb[3]+1),fill='black',width=2)
    im.save(path,dpi=(288,288))

def conceptual():
    # Keep the submitted nine domain concepts; omit transient/technical storage.
    p=Page('Концептуальная модель Fragrance',1640,1500)
    ents=[('user','Пользователь',70,230,'Код'),('order','Заказ',630,230,'Номер'),('item','Позиция заказа',1190,230,'Код'),
      ('role','Роль',70,650,'Код'),('status','Статус',630,650,'Код'),('bottle','Флакон',1190,650,'Код'),
      ('category','Категория',70,1180,'Название'),('accent','Акцент',630,1180,'Код'),('atm','Атмосфера',1190,1180,'Код')]
    for k,title,x,y,key in ents:
        p.node(k,title,x,y,220,70,fs=23);p.node(k+'_key',key,x+160,y-130,160,55,'oval',fs=23,underline=True)
        p.edge(k+'_key',k,[(x+240,y-75),(x+170,y)])
    def rel(k,title,x,y,a,b,pts1,pts2,m1,m2):
        p.node(k,title,x,y,210,100,'diamond',fs=21);p.edge(a,k,pts1);p.edge(k,b,pts2)
        for val,pt,pt2 in [(m1,pts1[0],pts1[1]),(m2,pts2[-1],pts2[-2])]:
            dist=math.dist(pt,pt2);dx=(pt2[0]-pt[0])/dist;dy=(pt2[1]-pt[1])/dist
            p.label(val,pt[0]+dx*40+(45 if dy else 0),pt[1]+dy*40-(20 if dx else 0),21)
    rel('place','оформляет',350,215,'user','order',[(290,265),(350,265)],[(560,265),(630,265)],'1','0..N')
    rel('contains','содержит',910,215,'order','item',[(850,265),(910,265)],[(1120,265),(1190,265)],'1','1..N')
    rel('hasrole','назначена',70,410,'user','role',[(180,300),(180,410)],[(180,510),(180,650)],'0..N','1')
    rel('state','имеет',630,410,'order','status',[(740,300),(740,410)],[(740,510),(740,650)],'0..N','1')
    rel('pack','выбран',1190,410,'item','bottle',[(1300,300),(1300,410)],[(1300,510),(1300,650)],'0..N','1')
    rel('classify','объединяет',350,1165,'category','accent',[(290,1215),(350,1215)],[(560,1215),(630,1215)],'1','0..N')
    rel('match','совместима',910,1165,'accent','atm',[(850,1215),(910,1215)],[(1120,1215),(1190,1215)],'0..N','0..N')
    rel('selectbase','включает',1190,880,'item','atm',[(1410,290),(1570,290),(1570,930),(1400,930)],[(1300,980),(1300,1180)],'0..N','1')
    rel('selectaccent','включает',630,880,'item','accent',[(1190,290),(1130,290),(1130,930),(840,930)],[(740,980),(740,1180)],'0..N','1')
    p.labels[-2]=('0..N',1140,320,21)
    return p.output('chen')

def usecases():
    p=Page('Варианты использования Fragrance',1450,1430)
    for key,label,x,y in [('guest','Гость',50,160),('buyer','Покупатель',50,760),('admin','Администратор',1320,670)]:p.node(key,label,x,y,60,100,'actor',fs=23)
    p.node('boundary','Fragrance',230,40,1000,1310,'frame')
    cases=[('catalog','Просматривать каталог',300,120),('compose','Собирать аромат\nи узнавать цену',300,260),('auth','Регистрироваться\nи входить',300,400),
    ('profile','Изменять профиль',300,620),('cart','Управлять корзиной',300,760),('checkout','Оформлять заказ',300,900),('own','Смотреть свои заказы,\nотменять и повторять',300,1040),
    ('catalogadmin','Вести каталог\nи совместимость',840,540),('ordersadmin','Обрабатывать заказы',840,720),('stats','Смотреть статистику\nи выгружать CSV',840,900),('exchange','Обмениваться каталогом\nв JSON',840,1080)]
    for k,t,x,y in cases:p.node(k,t,x,y,320,90,'oval',fs=23)
    for key in ['catalog','compose','auth']:p.edge('guest',key,[(110,200),(300,p.nodes[key]['y']+45)])
    for key in ['profile','cart','checkout','own']:p.edge('buyer',key,[(110,800),(300,p.nodes[key]['y']+45)])
    for key,x in [('catalogadmin',1260),('ordersadmin',1260),('stats',1220),('exchange',1200)]:
        y=p.nodes[key]['y']+45
        p.edge('admin',key,[(1320,710),(x,710),(x,y),(1160,y)])
    p.edge('buyer','guest',[(50,800),(20,800),(20,210),(50,210)],kind='generalization')
    return p.output('usecase')

def classes():
    # Twelve concrete JS classes. Fields/operations are checked against exports.
    p=Page('Классы приложения Fragrance',1587,1123)
    data=[
        ('CatalogExchange',['+ db: DB','+ catalog: CatalogManager','',
            '+ constructor(db)','+ validate(data)','+ export()','+ import(data)'],30,35,'lib/catalog-exchange.js'),
        ('CatalogManager',['+ db: DB','', '+ constructor(db)','+ values(kind, body)',
            '+ list(kind, query)','+ save(kind, inputId, body)','+ remove(kind, inputId)',
            '+ compatibility(inputId,\n    accentIds)','+ visibility(kind, inputId,\n    active)','+ selection(inputId)'],427,35,'lib/catalog.js'),
        ('Report',['+ db: DB','', '+ constructor(db)','+ statistics(query)','+ csv(data)',
            '+ download(query)'],824,35,'lib/statistics.js'),
        ('InputError',['«extends Error»','+ status: number','',
            '+ constructor(message,\n    status = 400)'],1221,35,'lib/quote.js'),
        ('OrderManager',['+ db: DB','+ statuses: OrderStatus','', '+ constructor(db)',
            '+ list(query)','+ get(orderId)','+ change(orderId, actorId, input)'],30,420,'lib/order-manager.js'),
        ('Order',['+ db: DB','+ userId: number','+ cart: Cart','+ statuses: OrderStatus','',
            '+ constructor(db, userId)','+ list()','+ get(orderId)','+ checkout(input)','+ repeat(orderId)'],427,420,'lib/shop.js'),
        ('Cart',['+ db: DB','+ userId: number','+ catalog: Catalog','',
            '+ constructor(db, userId)','+ read(lock = false)','+ change(action, input)','+ clear()'],824,420,'lib/shop.js'),
        ('Catalog',['+ db: DB','', '+ constructor(db)','+ atmospheres()','+ bottles()',
            '+ quote(input, lock = false)'],1221,420,'lib/quote.js'),
        ('OrderStatus',['+ db: DB','', '+ constructor(db)','+ allowed(status, role)',
            '+ record(orderId, actorId,\n    from, to, eventKind)',
            '+ change(orderId, actorId, role,\n    expected, next,\n    ownOnly = false)'],30,795,'lib/order-status.js'),
        ('Account',['+ db: DB','', '+ constructor(db)','+ find(userId)','+ register(input)',
            '+ authenticate(input)','+ updateProfile(user, input)'],427,795,'lib/account.js'),
        ('UserSession',['+ req: Request','+ accounts: Account','', '+ constructor(req, accounts)',
            '+ middleware(db, secret)','+ user()','+ token()','+ checkCsrf(supplied)',
            '+ signIn(userId)','+ signOut()'],824,795,'lib/user-session.js'),
        ('MysqlSessionStore',['«extends session.Store»','+ pool: DB','', '+ constructor(pool)',
            '+ get(sid, callback)','+ set(sid, data, callback)','+ destroy(sid, callback)',
            '+ touch(sid, data, callback)'],1221,795,'lib/session-store.js'),
    ]
    for name,rows,x,y,path in data:
        p.box(name,name,rows,x,y,336,18,row_height=22)
        if name=='UserSession':p.nodes[name]['underline_rows']=[4]
        n=p.nodes[name]
        label_x=250 if name=='OrderManager' else 525 if name=='Order' else 1320 if name=='InputError' else x+168
        p.label(path,label_x,y+n['h']+18,18)
    for a,b,pts in [
        ('CatalogExchange','CatalogManager',[(366,130),(427,130)]),
        ('Order','Cart',[(763,500),(824,500)]),
        ('Cart','Catalog',[(1160,500),(1221,500)]),
        ('OrderManager','OrderStatus',[(150,620),(150,795)]),
        ('Order','OrderStatus',[(660,680),(660,745),(280,745),(280,795)]),
        ('UserSession','Account',[(824,900),(763,900)]),
    ]:p.edge(a,b,pts)
    for a,b,pts in [
        ('OrderManager','Order',[(366,500),(427,500)]),
        ('UserSession','MysqlSessionStore',[(1160,870),(1221,870)]),
        ('Catalog','InputError',[(1500,420),(1500,185)]),
    ]:p.edge(a,b,pts,kind='dependency')
    for x,y in [(381,110),(412,110),(778,480),(809,480),(1175,480),(1206,480),
        (130,645),(130,775),(680,700),(300,775),(809,880),(778,880)]:p.label('1',x,y,16)
    p.label('DB – mysql2/promise; + – public; подчёркнутая операция – static; Request – запрос Express.',793.5,1105,18)
    return p.output('classes-A3')

def algorithm():
    # Retain transaction/branch order from the real checkout implementation.
    p=Page('Оформление заказа Fragrance',1400,1790)
    data=[('start','Начало',530,30,340,60,'terminal'),('auth','Авторизация\nи CSRF допустимы?',550,130,300,120,'diamond'),
      ('input','Контакты, ключ\nи ревизия\nкорректны?',550,300,300,120,'diamond'),('begin','Начать транзакцию;\nзаблокировать пользователя',480,470,440,80,'rect'),
      ('exists','Заказ с этим\nключом уже есть?',550,600,300,110,'diamond'),('load','Прочитать корзину;\nпроверить состав и цены',480,760,440,80,'rect'),
      ('valid','Корзина непуста\nи доступна?',550,900,300,110,'diamond'),('revision','Ревизия\nсовпадает?',550,1070,300,110,'diamond'),
      ('write','Создать заказ, снимки позиций\nи событие истории;\nочистить корзину',480,1240,440,100,'rect'),('commit','COMMIT; освободить соединение;\nвернуть заказ',480,1400,440,80,'rect'),('end','Конец',530,1600,340,60,'terminal'),
      ('reject','Отказать в обработке',1030,270,310,70,'rect'),('existing','Прочитать прежний заказ',1000,620,350,70,'rect'),('rollback','ROLLBACK; освободить\nсоединение; вернуть ошибку',20,1030,380,90,'rect'),
      ('mergecommit','',695,1365,10,10,'junction'),('mergeend','',695,1535,10,10,'junction')]
    for k,t,x,y,w,h,kind in data:p.node(k,t,x,y,w,h,kind,fs=21 if kind=='diamond' else 23)
    seq=['start','auth','input','begin','exists','load','valid','revision','write']
    for a,b in zip(seq,seq[1:]):
        aa=p.nodes[a];bb=p.nodes[b];p.edge(a,b,[(700,aa['y']+aa['h']),(700,bb['y'])],label='Нет' if a=='exists' else 'Да' if a in ('auth','input','valid','revision') else '')
    p.edge('auth','reject',[(850,190),(1185,190),(1185,270)],label='Нет')
    p.edge('input','reject',[(850,360),(1185,360),(1185,340)],kind='arrow',label='Нет')
    p.edge('exists','existing',[(850,655),(1000,655)],label='Да')
    p.edge('write','mergecommit',[(700,1340),(700,1370)])
    p.edge('mergecommit','commit',[(700,1370),(700,1400)])
    p.edge('existing','mergecommit',[(1175,690),(1175,1370),(700,1370)],kind='arrow')
    p.edge('commit','mergeend',[(700,1480),(700,1540)])
    p.edge('mergeend','end',[(700,1540),(700,1600)])
    p.edge('valid','rollback',[(550,955),(210,955),(210,1030)],label='Нет')
    p.edge('revision','rollback',[(550,1125),(440,1125),(440,1075),(400,1075)],kind='arrow',label='Нет')
    p.edge('write','rollback',[(480,1290),(210,1290),(210,1120)],kind='arrow',label='Сбой записи')
    p.edge('load','rollback',[(480,800),(160,800),(160,1030)],label='Сбой чтения')
    p.edge('rollback','mergeend',[(20,1075),(10,1075),(10,1540),(700,1540)])
    p.edge('reject','mergeend',[(1340,305),(1370,305),(1370,1540),(700,1540)],kind='arrow')
    return p.output('algorithm')

def components():
    p=Page('Компоненты приложения Fragrance',1000,970)
    data=[
        ('browser','Браузер\nHTML / CSS / JS',340,10,320,100),
        ('server','HTTP-сервер\nNode.js / Express',340,160,320,100),
        ('routes','Маршруты и доступ\ncustomer / admin',280,310,440,100),
        ('catalog','Каталог\ncatalog / quote',20,480,300,120),
        ('orders','Заказы\nshop /\norder-status',350,480,300,120),
        ('reports','Отчёты\nstatistics /\ncatalog-exchange',680,480,300,120),
        ('pool','Пул соединений\nmysql2/promise',280,680,440,100),
        ('database','База данных\nMySQL 8',340,850,320,100),
    ]
    for k,t,x,y,w,h in data:p.node(k,t,x,y,w,h,'component',fs=34)
    for a,b,pts in [
        ('browser','server',[(500,110),(500,160)]),
        ('server','routes',[(500,260),(500,310)]),
        ('routes','catalog',[(350,410),(350,445),(170,445),(170,480)]),
        ('routes','orders',[(500,410),(500,480)]),
        ('routes','reports',[(650,410),(650,445),(830,445),(830,480)]),
        ('catalog','pool',[(170,600),(170,640),(360,640),(360,680)]),
        ('orders','pool',[(500,600),(500,680)]),
        ('reports','pool',[(830,600),(830,640),(640,640),(640,680)]),
        ('routes','pool',[(280,360),(5,360),(5,730),(280,730)]),
        ('server','pool',[(660,210),(995,210),(995,740),(720,740)]),
        ('pool','database',[(500,780),(500,850)]),
    ]:p.edge(a,b,pts,kind='dependency')
    p.label('HTTP / JSON',620,135,34)
    p.label('SQL',560,815,34)
    p.label('Сессии',120,405,34)
    # Public catalog routes in server.js also use the pool directly.
    p.node('public-label','Открытый\nкаталог',760,275,210,85,'text',fs=34)
    return p.output('components')


def order_states():
    p=Page('Состояния заказа Fragrance',1160,950)
    p.node('start','',573,25,14,14,'junction')
    for k,t,x,y in [('new','Новый',420,100),('processing','В работе',60,400),('cancelled','Отменён',780,400),('completed','Завершён',60,800)]:
        p.node(k,t,x,y,320,110,'state',fs=38)
    for a,b,pts in [
        ('start','new',[(580,39),(580,100)]),
        ('new','processing',[(420,155),(220,155),(220,400)]),
        ('new','cancelled',[(740,155),(940,155),(940,400)]),
        ('processing','cancelled',[(380,455),(780,455)]),
        ('processing','completed',[(220,510),(220,800)]),
    ]:p.edge(a,b,pts,kind='arrow')
    for k,t,x,y,w,h in [
        ('accept','Принять в работу\nАдминистратор',240,250,370,85),
        ('cancel-new','Отменить\nПокупатель\n(владелец) или\nадминистратор',660,215,270,160),
        ('cancel-processing','Отменить\nАдминистратор',390,355,330,85),
        ('complete','Завершить\nАдминистратор',250,610,370,85),
    ]:p.node(k,t,x,y,w,h,'text',fs=34)
    return p.output('order-states')


def a3_pdf():
    path=OUT/'physical-A3.pdf';cw,ch=A3;c=Canvas(str(path),pagesize=(cw,ch))
    im=Image.open(OUT/'physical.png'); margin=25
    factor=min((cw-2*margin)/im.width,(ch-2*margin)/im.height)
    iw,ih=im.width*factor,im.height*factor
    c.drawImage(ImageReader(im),(cw-iw)/2,(ch-ih)/2,iw,ih);c.showPage();c.save()

def build():
    OUT.mkdir(exist_ok=True,parents=True)
    schema()
    pages=[usecases(),conceptual(),algorithm(),*database_models(),classes(),components(),order_states()]
    mx=E.Element('mxfile',host='app.diagrams.net')
    for page in pages:mx.append(copy.deepcopy(page))
    E.indent(mx);E.ElementTree(mx).write(OUT/'Fragrance-complete.drawio',encoding='utf-8',xml_declaration=True)
    if not (OUT/'physical-A3.pdf').exists():a3_pdf()
    print('OK: eight diagram types; SQL has 15 tables and 21 FK; physical source preserved.')

if __name__=='__main__':build()
