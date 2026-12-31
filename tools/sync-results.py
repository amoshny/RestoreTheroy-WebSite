"""Render factual photo cases and their index from results/cases.json."""
import argparse,json,re
from html import escape as esc
from pathlib import Path
root=Path(__file__).resolve().parent.parent
parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--check',action='store_true');args=parser.parse_args()
cases=json.loads((root/'results/cases.json').read_text())
template=(root/'tools/results-template.html').read_text()
def link(url,label):return f'<a href="{esc(url)}">{esc(label)}</a>'
def image_sources(url,preview,width,sizes):
 if not preview:return f'src="{esc(url,quote=True)}"'
 return f'src="{esc(preview,quote=True)}" srcset="{esc(preview,quote=True)} 480w, {esc(url,quote=True)} {width}w" sizes="{sizes}"'
def actions(c):
 query='extra=deep-clean' if c['service']=='deep-clean' else 'service='+c['service']
 return f'<div class="rt-hero-actions"><a class="rt-primary" href="/request-a-quote/?{query}">Request a Detail</a><a class="rt-quote-secondary" href="sms:+18588882707">Text Ace</a><a class="rt-quote-secondary" href="tel:+18588882707">Call Ace</a></div>'
def render(title,description,path,image,main):
 s=template
 for key,value in {'TITLE':title,'DESCRIPTION':description,'URL':'https://restoretheory.net/'+path,'IMAGE':'https://restoretheory.net'+image}.items():s=s.replace('{{'+key+'}}',esc(value,quote=True))
 if path=='results/':
  s=s.replace('<a href="/essential-detail/">Full Detail</a></nav>', '<a href="/essential-detail/">Full Detail</a><a href="/services/">All detailing services</a></nav>', 1)
 return '\n'.join(line.rstrip() for line in s.replace('{{MAIN}}',main).split('\n'))
def write(path,s):
 p=root/path
 # Metadata is owned by sync-metadata.py, so don't erase its generated block on repeat rendering.
 if p.exists():
  m=re.search(r'    <script type="application/ld\+json" data-site-metadata>.*?</script>\n',p.read_text(),re.S)
  if m:s=s.replace('</head>',m[0]+'</head>')
 if not p.exists() or p.read_text()!=s:
  if args.check:raise SystemExit('Stale results page: '+path)
  p.parent.mkdir(parents=True,exist_ok=True);p.write_text(s)
for c in cases:
 title=esc(c['title']);photos=[]
 if c.get('combined'):
  url=c['combined']
  photos.append(f'<figure class="rt-detail-photo"><a href="{url}" aria-label="Open original before and after image: {title}"><img src="{url}" width="1280" height="720" alt="{title}: original side-by-side before and after photograph" decoding="async" fetchpriority="high"></a><figcaption>Before (left) · After (right)</figcaption></figure>')
 else:
  for state in ['before','after']:
   url=c.get(state+'Image') or f'/images/portfolio/normalized/{c["photo"]}-{state}.jpg'
   priority=' fetchpriority="high"' if state=='before' else ''
   lazy=' loading="lazy"' if state=='after' else ''
   width,height=c.get(state+'Dimensions',[600,750])
   source=image_sources(url,c.get(state+'Preview'),width,'(max-width: 700px) 90vw, 45vw')
   photos.append(f'<figure class="rt-detail-photo"><a href="{url}" aria-label="Open full {state} photo: {title}"><img {source} width="{width}" height="{height}" alt="{esc(c[state])}" decoding="async"{priority}{lazy}></a><figcaption>{state.title()}</figcaption></figure>')
 if c['slug']=='lincoln-rear-seat-deep-clean':
  cargo='''<section class="rt-detail-section" id="cargo"><div class="container"><h2>Lincoln cargo area</h2><p class="rt-detail-lead">A second Lincoln comparison shows the cargo space before and after cleaning. The images document the visible change; they do not establish a treatment method.</p><div class="rt-detail-compare"><figure class="rt-detail-photo"><img src="/images/portfolio/normalized/lincoln-cargo-before.jpg" width="600" height="750" loading="lazy" alt="Lincoln cargo area before cleaning"><figcaption>Before</figcaption></figure><figure class="rt-detail-photo"><img src="/images/portfolio/normalized/lincoln-cargo-after.jpg" width="600" height="750" loading="lazy" alt="Lincoln cargo area after cleaning"><figcaption>After</figcaption></figure></div></div></section>'''
 else:cargo=''
 extra_sections=[]
 for pair in c.get('extraPairs',[]):
  pair_photos=[]
  for state in ('before','after'):
   url=pair[state+'Image'];width,height=pair[state+'Dimensions']
   source=image_sources(url,pair.get(state+'Preview'),width,'(max-width: 700px) 90vw, 45vw')
   pair_photos.append(f'<figure class="rt-detail-photo"><a href="{esc(url,quote=True)}" aria-label="Open {state} photo: {esc(pair["heading"])}"><img {source} width="{width}" height="{height}" loading="lazy" decoding="async" alt="{esc(pair[state+"Alt"])}"></a><figcaption>{state.title()}</figcaption></figure>')
  extra_sections.append(f'<section class="rt-detail-section"><div class="container"><h2>{esc(pair["heading"])}</h2><p class="rt-detail-lead">{esc(pair["description"])}</p><div class="rt-detail-compare">{"".join(pair_photos)}</div></div></section>')
 extra=''.join(extra_sections)
 others=''.join(link('/results/'+x['slug']+'/',x['title']) for x in cases if x!=c)
 service_link=link('/'+c['servicePath']+'/', 'Learn about separately quoted deep cleaning' if c['service']=='deep-clean' else 'See '+c['serviceName']+' inclusions and starting price')
 work_section=f'<h2>The work</h2><p class="rt-detail-lead">{esc(c["work"])}</p>' if c.get('work') else ''
 area_link=f'<p>{link("/"+c["areaPath"]+"/", "Mobile detailing in "+c["areaName"])}</p>' if c.get('areaPath') else ''
 main=f'''<main id="main-content">
 <nav class="container rt-detail-path" aria-label="Breadcrumb"><a href="/">Home</a><span>/</span><a href="/results/">Results</a><span>/</span><span aria-current="page">{title}</span></nav>
 <header class="rt-detail-hero" id="top"><div class="container rt-detail-intro rt-detail-intro-case"><div><p class="rt-section-kicker">REAL BEFORE &amp; AFTER · RESTORE THEORY</p><h1>{title}</h1><p class="rt-detail-lead">{esc(c['summary'])}</p>{actions(c)}<p class="rt-detail-trust">Owner-operated · I bring my own water and power</p></div><div class="rt-detail-compare" role="group" aria-label="{title}: before and after">{''.join(photos)}</div></div></header>
 <section class="rt-detail-section"><div class="container rt-detail-reading"><h2>What the photos show</h2><h3>Before</h3><p class="rt-detail-lead">{esc(c['before'])}</p><h3>After</h3><p class="rt-detail-lead">{esc(c['after'])}</p>{work_section}<h2>Where to look</h2><p class="rt-detail-lead">{esc(c['focus'])}</p><p class="rt-detail-lead">Photographs show one vehicle at the time of its detail. Results for another car depend on its materials, condition and previous treatment.</p></div></section>
{cargo}
{extra}
 <section class="rt-detail-section"><div class="container rt-detail-reading"><h2>Choosing care for your own car</h2><p class="rt-detail-lead">{esc(c['decision'])}</p><p>{service_link}</p>{area_link}<p class="rt-detail-lead">I’ll review what needs attention and agree on the work and any additional charges before starting.</p></div></section>
 <section class="rt-detail-section rt-detail-contact"><div class="container"><h2>Show me what needs attention</h2><p>Request a detail online, or text photos of the areas you want cleaned. I’ll confirm the appropriate service, quote and appointment with you.</p>{actions(c)}<p>{link('/service-areas/','Check your service area')}</p></div></section>
 <nav class="rt-detail-section" aria-label="More real detailing cases"><div class="container"><h2>More real results</h2><div class="rt-detail-link-list">{others}</div></div></nav>
 </main>'''
 image=c.get('combined') or c.get('afterImage') or f'/images/portfolio/normalized/{c["photo"]}-after.jpg'
 write('results/'+c['slug']+'/index.html',render(c.get('seoTitle', c['title']+' — Before & After'),c.get('seoDescription', c['summary']+' Compare real Restore Theory photos and find a suitable detailing service.'),'results/'+c['slug']+'/',image,main))
def case_image(c):return c.get('combined') or c.get('afterImage') or f'/images/portfolio/normalized/{c["photo"]}-after.jpg'
cards=''.join(f'<article class="rt-package rt-case-card"><a href="/results/{c["slug"]}/"><img {image_sources(case_image(c),c.get("afterPreview"),c.get("afterDimensions",[600,750])[0],"(max-width: 700px) 90vw, 45vw")} width="{c.get("afterDimensions",[600,750])[0]}" height="{c.get("afterDimensions",[600,750])[1]}" loading="lazy" decoding="async" alt="{esc(c["after"])}"><h2>{esc(c["title"])}</h2></a><p>{esc(c["summary"])}</p><a href="/{c["servicePath"]}/">{("Learn about extra cleaning" if c["service"]=="deep-clean" else "Explore "+esc(c["serviceName"]))}</a></article>' for c in cases)
main=f'''<main id="main-content"><nav class="container rt-detail-path" aria-label="Breadcrumb"><a href="/">Home</a><span>/</span><span aria-current="page">Real results</span></nav><header class="rt-detail-hero" id="top"><div class="container"><p class="rt-section-kicker">REAL WORK · RESTORE THEORY</p><h1>Car detailing before and after in San Diego</h1><p class="rt-detail-lead">Explore {len(cases)} photographed examples of interior and exterior detailing. Each comparison links to service information that may suit similar cleaning needs.</p><p class="rt-detail-lead">Open each example to compare the photos and find the service options for your own vehicle. Lighting and camera angles can differ.</p><div class="rt-hero-actions"><a class="rt-primary rt-hero-text" href="/request-a-quote/">Request a Detail</a><a class="rt-quote-secondary" href="/interior-detailing/">Interior Detail</a><a class="rt-quote-secondary" href="/essential-detail/">Full Detail</a></div></div></header><section class="rt-detail-section"><div class="container rt-case-grid">{cards}</div></section><nav class="rt-detail-section"><div class="container rt-detail-link-list">{link('/#gallery','Browse the full photo gallery')}{link('/service-areas/','Explore service areas')}{link('/request-a-quote/','Request a detail online')}</div></nav></main>'''
write('results/index.html',render('Car Detailing Before & After in San Diego',f'See {len(cases)} real San Diego car detailing before-and-after examples. Compare interior and exterior results, explore the work, and choose a service for your car.','results/','/images/portfolio/normalized/lincoln-rear-after.jpg',main))
print(f'{len(cases)} photo cases and results hub match results/cases.json.')
