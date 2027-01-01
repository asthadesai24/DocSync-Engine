#!/usr/bin/env bash
# Only run in the offline test container described in the release report.
set -euo pipefail
cd /tmp
for path in /data/db /data/configdb; do
  mountpoint -q "$path"
  test -z "$(ls -A "$path")"
done
mkdir /data/db/source /data/configdb/restore
start_db() {
  mongod --dbpath "$1" --bind_ip 127.0.0.1 --port 37117 \
    --wiredTigerCacheSizeGB 0.25 --logpath "/tmp/$2.log" </dev/null &
  pid=$!
  for i in {1..60}; do
    kill -0 "$pid"
    if grep -q 'Waiting for connections' "/tmp/$2.log" 2>/dev/null; then return; fi
    sleep 0.25
  done
  exit 1
}
stop_db() {
  kill -TERM "$pid"
  wait "$pid"
}
query() {
  mongosh --quiet --norc --port 37117 documentation_reconciliation --eval "$1" </dev/null
}
snapshot() {
  query '
    const names=db.getCollectionNames().sort()
    if(names.join()!=="audit_records,events") throw Error("Unexpected collections")
    for(const n of names){
      const c=db[n], events=n==="events", key=events?"eventId":"auditId"
      const docs=c.find().sort({_id:1}).toArray()
      const idx=c.getIndexes().sort((a,b)=>a.name.localeCompare(b.name))
      const rows=c.find({diagramId:"fixture"}).sort({timestamp:1,[key]:1}).toArray()
      if(docs.length!==3 || idx.length!==(events?4:3) ||
         !idx.some(i=>i.unique && i.key[key]===1) ||
         rows.map(r=>r[key]).join()!=="first,second") throw Error(n)
      const hash=require("crypto").createHash("sha256")
      hash.update(EJSON.stringify([docs,idx,rows],{relaxed:false}))
      print(n,docs.length,idx.length,rows.length,hash.digest("hex"))
    }'
}
start_db /data/db/source source
query '
  for(const name of ["events","audit_records"]){
    const c=db[name], key=name==="events"?"eventId":"auditId"
    c.createIndex({[key]:1},{unique:true})
    c.createIndex({diagramId:1,timestamp:1,[key]:1})
    if(name==="events") c.createIndex({timestamp:1})
    c.insertMany(["second","first","other"].map((id,i)=>({
      _id:i,[key]:id,diagramId:i===2?"control":"fixture",
      timestamp:new Date(1000),payload:{revision:i+1}
    })))
  }'
before=$(snapshot)
echo "$before"
stop_db
tar -cpf cold.tar -C /data/db/source .
sha256sum cold.tar > cold.sha256
stat -c '%s bytes' cold.tar
sha256sum -c cold.sha256
cat cold.sha256
start=$(date +%s%3N)
tar -xpf cold.tar -C /data/configdb/restore
tar -df cold.tar -C /data/configdb/restore
start_db /data/configdb/restore target
echo "Restore to readiness: $(( $(date +%s%3N) - start )) ms"
after=$(snapshot)
echo "$after"
stop_db
[[ -n "$before" && "$before" == "$after" ]]
echo 'PASS populated cold restore'
