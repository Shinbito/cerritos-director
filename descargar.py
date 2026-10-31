import os
from roboflow import Roboflow

rf = Roboflow(api_key=os.environ["ROBOFLOW_API_KEY"])
proyecto = rf.workspace("david-revetria-orellana").project("futbol-5x5-stats")

dataset = proyecto.version(5).download("coco", location="dataset")
print(dataset.location)