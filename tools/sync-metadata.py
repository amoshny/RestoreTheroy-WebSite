"""Generate static organization and breadcrumb metadata without invented locations."""
from pathlib import Path
import json,re,argparse
from html import unescape
root=Path(__file__).resolve().parent.parent
parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('--check',action='store_true')
args=parser.parse_args()
pages=sorted(root.rglob('index.html'))
areas=json.loads((root/'service-areas.json').read_text())
for file in pages:
    old=file.read_text()
    name=unescape(re.search(r'<title>(.*?)</title>',old)[1]).split(' | ')[0]
    path=file.relative_to(root).as_posix().removesuffix('index.html')
    url='https://restoretheory.net/'+path
    if not path:
        nodes=[
            {'@type':'Organization','@id':'https://restoretheory.net/#business','name':'Restore Theory',
             'url':url,'telephone':'+18588882707','areaServed':[area['name'] for area in areas],
             'sameAs':['https://maps.app.goo.gl/646HvqYnGiE1Yz1LA','https://instagram.com/restoretheorysd']},
            {'@type':'WebSite','@id':'https://restoretheory.net/#website','url':url,'name':'Restore Theory',
             'publisher':{'@id':'https://restoretheory.net/#business'}}
        ]
    else:
        crumbs=[{'@type':'ListItem','position':1,'name':'Home','item':'https://restoretheory.net/'}]
        if path in {'mobile-rv-detailing/','mobile-hand-car-wash/','car-upholstery-leather-cleaning/'}:
            crumbs.append({'@type':'ListItem','position':2,'name':'Services','item':'https://restoretheory.net/services/'})
        if path.startswith('results/') and path!='results/':
            crumbs.append({'@type':'ListItem','position':2,'name':'Real results','item':'https://restoretheory.net/results/'})
        if path.startswith('blog/') and path!='blog/':
            crumbs.append({'@type':'ListItem','position':2,'name':'Blog','item':'https://restoretheory.net/blog/'})
        if path.startswith('mobile-detailing-'):
            crumbs.append({'@type':'ListItem','position':2,'name':'Service Areas','item':'https://restoretheory.net/service-areas/'})
        crumbs.append({'@type':'ListItem','position':len(crumbs)+1,'name':name,'item':url})
        nodes=[{'@type':'BreadcrumbList','itemListElement':crumbs}]
        # Keep hand-authored service facts when regenerating generic breadcrumbs.
        # Area pages have their own generated Service node below.
        if not path.startswith('mobile-detailing-'):
            existing=re.search(r'<script type="application/ld\+json" data-site-metadata>\s*(.*?)\s*</script>',old,re.S)
            if existing:
                current=json.loads(existing[1])
                nodes.extend(node for node in current.get('@graph',[]) if node.get('@type')!='BreadcrumbList')
        if path.startswith('mobile-detailing-'):
            area_slug=path.removeprefix('mobile-detailing-').strip('/')
            area=next((item for item in areas if item['slug']==area_slug),None)
            if area:
                nodes.append({'@type':'Service','@id':url+'#service',
                              'name':'Mobile auto detailing in '+area['name'],
                              'serviceType':'Mobile auto detailing',
                              'provider':{'@id':'https://restoretheory.net/#business'},
                              'areaServed':{'@type':'Place','name':area['name']+', California'},
                              'url':url})
    expected={'@context':'https://schema.org','@graph':nodes}
    current_block=re.search(r'<script type="application/ld\+json" data-site-metadata>\s*(.*?)\s*</script>',old,re.S)
    if current_block and json.loads(current_block[1])==expected:
        continue
    markup='    <script type="application/ld+json" data-site-metadata>\n    '+json.dumps(expected,ensure_ascii=False)+'\n    </script>'
    if 'data-site-metadata' in old:
        new=re.sub(r'    <script type="application/ld\+json" data-site-metadata>.*?</script>',lambda m:markup,old,count=1,flags=re.S)
    else:
        new=old.replace('</head>',markup+'\n</head>',1)
    if old!=new:
        if args.check:raise SystemExit('Stale metadata in '+str(file.relative_to(root)))
        file.write_text(new)
print('Organization and breadcrumb metadata match the page routes.')
