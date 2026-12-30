import csv,json,collections,io,os,urllib.request
from concurrent.futures import ThreadPoolExecutor
from PIL import Image
N={r['LabelName']:r['DisplayName'] for r in csv.DictReader(open('oi/oidv7-class-descriptions.csv',encoding='utf-8'))}
S=collections.defaultdict(set)
for r in csv.DictReader(open('oi/test_labels.csv')):
    if float(r['Confidence'])==1: S[r['ImageID']].add(N.get(r['LabelName']))
bad={'Chicken meat','Food','Dish','Toy','Cartoon','Illustration','Drawing','Statue','Sculpture','Painting','Art','Recipe','Cuisine','Duck','Goose','Turkey','Domestic turkey','Peafowl','Fried food'}
T=[i for i,s in S.items() if s&{'Chicken','Rooster'} and not s&bad]; L=[('test',i) for i in T]+[('validation',i) for i in json.load(open('oi/hens.json'))]
I={}
for s,f in(('test','oi/test_info.csv'),('validation','oi/validation-images-with-rotation.csv')):
    ids={i for a,i in L if a==s}
    for r in csv.DictReader(open(f,encoding='utf-8')):
        if r['ImageID'] in ids: I[r['ImageID']]=(r['License'],r['Author'],r['OriginalLandingURL'])
def g(a):
    s,i=a; f=f'hens/{i}.jpg'
    if os.path.exists(f): return i
    try:
        im=Image.open(io.BytesIO(urllib.request.urlopen(f"https://open-images-dataset.s3.amazonaws.com/{s}/{i}.jpg",timeout=12).read())).convert('RGB'); im.thumbnail((640,640)); im.save(f,quality=90); return i
    except Exception as e: print(repr(e)[:120]); return None
with ThreadPoolExecutor(12) as P: ok=[i for i in P.map(g,L) if i]
json.dump({i:I.get(i) for i in ok},open('oi/hens_info.json','w')); print(len(L),len(ok),collections.Counter(I[i][0] for i in ok if i in I))
from PIL import ImageDraw
from PIL import ImageOps
ok=sorted(ok)
for p in range(0,len(ok),150):
    W=Image.new('RGB',(1500,1000)); d=ImageDraw.Draw(W)
    for a,i in enumerate(ok[p:p+150]): x,y=(a%15)*100,(a//15)*100; W.paste(ImageOps.fit(Image.open(f'hens/{i}.jpg'),(100,100)),(x,y)); d.text((x+2,y+2),str(p+a),fill=(255,255,0),stroke_width=2,stroke_fill=(0,0,0))
    W.save(f'hens{p//150}.jpg',quality=85)
