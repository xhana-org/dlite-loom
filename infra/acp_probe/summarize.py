import json,sys
for line in open(sys.argv[1],encoding='utf-8'):
    r=json.loads(line); s=r['step']; d=r['data']
    if s.endswith('.notify'):
        u=d.get('update',{}); k=u.get('sessionUpdate')
        brief={kk:vv for kk,vv in u.items() if kk!='sessionUpdate'}
        t=json.dumps(brief,ensure_ascii=False)
        print(f"{r['ms']:>6} {s} {k}: {t[:300]}")
    else:
        print(f"{r['ms']:>6} {s}: {json.dumps(d,ensure_ascii=False)[:1800]}")
