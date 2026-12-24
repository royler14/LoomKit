"""Optional conversion with CadQuery. One part per STEP, preserve model coordinates."""
from pathlib import Path
import argparse
import cadquery as cq
parser=argparse.ArgumentParser()
parser.add_argument("models",type=Path,nargs="+")
parser.add_argument("--out",type=Path,default=Path("."))
args=parser.parse_args()
args.out.mkdir(parents=True,exist_ok=True)
for path in args.models:
    dst=args.out/(path.stem+".stl")
    if dst.exists():
        raise FileExistsError(dst)
    shape=cq.importers.importStep(str(path))
    cq.exporters.export(shape,str(dst),tolerance=.08,angularTolerance=.15)
    print(dst)
