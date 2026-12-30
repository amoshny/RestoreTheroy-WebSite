"""Build a public-only comparison bundle for independent sitewide review."""
import argparse, importlib.util, subprocess
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
spec=importlib.util.spec_from_file_location("motion_bundle",Path(__file__).with_name("build-motion-preview.py"))
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
routes={"mobile-detailing-poway/index.html","mobile-detailing-pacific-beach/index.html","results/tesla-model-3-sale-prep-torrey-highlands/index.html","blog/how-long-does-mobile-detailing-take/index.html","services/index.html","service-areas/index.html","request-a-quote/index.html","privacy/index.html"}
p=argparse.ArgumentParser();p.add_argument("root",type=Path);p.add_argument("output",type=Path);args=p.parse_args()
root=args.root.resolve();m.PAGES=set(routes)
for f in ("sitewide-motion.js","vendor/gsap-3.15.1.min.js","vendor/lenis-1.3.32.min.js"):
    if (root/f).is_file():m.PAGES.add(f)
files,missing=m.collect(root)
sha=subprocess.check_output(["git","-C",str(root),"rev-parse","HEAD"],text=True).strip()
args.output.parent.mkdir(parents=True,exist_ok=True)
with ZipFile(args.output,"w",compression=ZIP_DEFLATED,compresslevel=5) as z:
    for f in files:z.write(root/f,f)
    z.writestr("MOTION_REVIEW.txt","Exact public source commit "+sha+"\nIncluded representative public pages:\n"+ "\n".join(sorted(routes))+"\nServe locally; block ALL outbound network and do not submit booking. No private configuration, no .git, no customer records. Limited bundle navigation to other routes may not resolve. Optional missing assets: "+", ".join(missing))
print(sha,len(files),args.output.stat().st_size,args.output)
