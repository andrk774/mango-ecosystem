"""Read-only inventory. Never emits environment values or file contents."""
import json,subprocess
from datetime import datetime,timezone

def inspect(names):
    return json.loads(subprocess.check_output(['docker','inspect',*names])) if names else []

names=subprocess.check_output(['docker','ps','--format','{{.Names}}']).decode().splitlines()
rows=[]
for c in inspect(names):
    rows.append({
        'name':c['Name'].lstrip('/'),'image':c['Config']['Image'],'image_id':c['Image'],
        'health':c['State'].get('Health',{}).get('Status','running'),
        'user':c['Config'].get('User',''),'privileged':c['HostConfig']['Privileged'],
        'read_only_root':c['HostConfig']['ReadonlyRootfs'],
        'ports':c['NetworkSettings']['Ports'],
        'environment_keys':sorted(v.split('=',1)[0] for v in c['Config'].get('Env',[])),
        'mounts':[{k:m.get(k) for k in ['Type','Source','Destination','RW']} for m in c['Mounts']],
    })
print(json.dumps({'observed_at':datetime.now(timezone.utc).isoformat(),'containers':rows},indent=2))
