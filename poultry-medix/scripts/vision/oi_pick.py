import csv,random,collections,json,sys
random.seed(7)
N={r['LabelName']:r['DisplayName'] for r in csv.DictReader(open('oi/oidv7-class-descriptions.csv',encoding='utf-8'))}
pos=collections.defaultdict(set)
for r in csv.DictReader(open('oi/oidv7-val-annotations-human-imagelabels.csv')):
    if float(r['Confidence'])==1: pos[r['ImageID']].add(N.get(r['LabelName'],r['LabelName']))
by=collections.defaultdict(list)
for i,s in pos.items():
    for c in s: by[c].append(i)
ban={'Chicken','Rooster','Hen','Poultry','Turkey','Duck','Goose','Fowl','Galliformes','Chicken meat','Phasianidae','Junglefowl','Domestic turkey','Wild turkey','Livestock farming','Comb','Quail','Guinea fowl','Chick','Partridge','Beak','Water bird','Ducks, geese and swans','Waterfowl','Swan'}
want={'animals':(330,['Goat','Cattle','Cow','Sheep','Cat','Dog','Horse','Parrot','Pigeon','Sparrow','Crow','Rabbit','Monkey','Fish','Pigeons and doves','Peafowl','Owl','Eagle','Lizard','Insect','Mouse','Rat','Squirrel']),
'ground_food':(330,['Soil','Gravel','Sand','Mud','Rubble','Pebble','Concrete','Asphalt','Straw','Hay','Wood chips','Mulch','Rice','Cereal','Grain','Flooring','Wood','Moss','Lichen','Fungus','Rust','Geology','Rock','Bark','Compost','Road surface','Stew','Curry','Chocolate','Meat','Bread','Vegetable','Nut','Seed','Bean']),
'people_places':(330,['Person','Human hand','Human foot','Human face','Man','Woman','House','Building','Room','Tree','Car','Bus','Motorcycle','Bicycle','Flower','Food','Furniture','Kitchen','Clothing','Shoe','Toy','Bottle','Street','River','Sky','Field','Barn','Shed']),
'documents_blur':(110,['Text','Document','Paper','Book','Screenshot','Font','Poster','Computer monitor','Mobile phone','Handwriting','Darkness','Night'])}
print({c:len(by[c]) for g in want.values() for c in g[1]})
used=set();out=[]
for g,(n,cl) in want.items():
    cl=[c for c in cl if by[c]]; pools={c:random.sample(by[c],len(by[c])) for c in cl}; k=0
    while k<n and any(pools.values()):
        for c in cl:
            while pools[c]:
                i=pools[c].pop()
                if i in used or pos[i]&ban: continue
                used.add(i);out.append((g,c,i));k+=1;break
            if k>=n:break
M={}
for r in csv.DictReader(open('oi/validation-images-with-rotation.csv',encoding='utf-8')):
    if r['ImageID'] in used: M[r['ImageID']]=r
json.dump([dict(group=g,cls=c,id=i,lic=M[i]['License'],author=M[i]['Author'],page=M[i]['OriginalLandingURL'],labels=sorted(pos[i])) for g,c,i in out],open('oi/pick.json','w'))
print(len(out),collections.Counter(M[i]['License'] for _,_,i in out))
