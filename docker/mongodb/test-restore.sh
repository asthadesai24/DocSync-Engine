#!/usr/bin/env bash
# Run inside a disposable, network-disabled MongoDB container only.
set -euo pipefail
work=$(mktemp -d)
cd "$work"
for port in 37117 37118; do
  mkdir "$port"
  mongod --fork --bind_ip 127.0.0.1 --port "$port" --dbpath "$work/$port" \
    --logpath "$work/$port.log" --wiredTigerCacheSizeGB 0.25
done

source_db=mongodb://127.0.0.1:37117/rehearsal
target_db=mongodb://127.0.0.1:37118/rehearsal
mongosh "$source_db" --quiet --eval '
  db.events.createIndex({eventId:1}, {unique:true})
  db.events.insertMany([
    {eventId:"e1", at:new Date(1000), payload:{revision:1}},
    {eventId:"e2", at:new Date(2000), payload:{revision:2}}
  ])
  db.audit.insertOne({eventId:"e1", action:"created"})
'
snapshot() {
  mongosh "$1" --quiet --eval '
    const names = db.getCollectionNames().sort()
    if (names.join(",") !== "audit,events" || db.events.countDocuments() !== 2 ||
        db.audit.countDocuments() !== 1 || !db.events.getIndexes().some(i => i.unique && i.key.eventId))
      throw Error("Incomplete fixture")
    print(EJSON.stringify(names.map(n => [
      n, db[n].find().sort({_id:1}).toArray(),
      db[n].getIndexes().sort((a,b) => a.name.localeCompare(b.name))
    ]), {relaxed:false}))
  '
}
before=$(snapshot "$source_db")
mongodump --uri="$source_db" --gzip --archive=backup.gz
mongorestore --port=37118 --nsInclude='rehearsal.*' --gzip --archive=backup.gz --stopOnError
after=$(snapshot "$target_db")
[[ "$before" == "$after" ]] || { echo 'Document or index mismatch' >&2; exit 1; }
echo 'PASS: restored 3 documents across 2 collections with matching indexes'
