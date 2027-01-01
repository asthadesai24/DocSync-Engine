# DocSync-Engine v0.2.0 release readiness

1 January 2027 · Increment 1 · Dockerization

**Recovery checks passed for the tested snapshots.** The available clean backup
passed a physical restore. It predates application collection creation.
It cannot recover later indexes or demonstrate recovery of event or audit history.
The [synthetic test](step-8-integration.md#isolated-backup-and-restore-rehearsal)
separately recovered three documents and indexes using logical backup tools.

## Backup evidence

The [MongoDB runbook](mongodb/README.md#cold-backup-checks) identifies
`clean-20270101-094153` as the clean cold snapshot. The earlier unclean
set was excluded. Both tar files passed path, entry type and adjacent SHA-256
checks. The hashes remained identical after the test. Adjacent hashes establish
consistency, without independently authenticating the source.

| Archive | Bytes | Entries | SHA-256 |
|---|---:|---:|---|
| db.tar | 211911168 | 134 | EE8E1ACF0189F26821CE823E5B0A6CA39579F96C206C2BC531F4AF6EFDA2D873 |
| configdb.tar | 1536 | 1 | 08CBD663765D730D3A6364354E37F103F4C338654AD5E8E925CC957A64C44D90 |

Total size was **211,912,704 bytes**. The config archive held only its directory.
The database archive included WiredTiger metadata.

## Recovery timeline and isolation

The Compose-pinned MongoDB image (SHA-256
`409c6c0c62512e19f2b24460e17d5114ed147d555ef4b782d72c902cb816c81c`)
ran with networking disabled, no published ports, a read-only backup mount
and two fresh, exclusively attached volumes per attempt. Each extraction
required empty destinations and preserved numeric ownership and modes.

The first attempt stopped before server startup. A premature mongosh probe
changed shell logs in the extraction directory during tar comparison.
The retry observed Docker logs externally until MongoDB accepted connections.

| Successful retry milestone | UTC | Elapsed |
|---|---|---:|
| Container started | 09:30:51.884 | 0 s |
| Both tar comparisons passed before MongoDB startup | 09:31:11.246 | 19.36 s |
| MongoDB waiting for connections | 09:31:13.178 | 21.29 s |

The snapshot was approximately 5 h 19 min old assuming its directory timestamp
is local IST. Timing excludes provisioning and subsequent verification.

## Results

| Check | Result |
|---|---|
| Physical data | Both extracted trees matched archived entries before startup. No nested archive roots. |
| Access | Admin and app authenticated with expected roles. Exact app privileges matched. Anonymous, unrelated, cross-database and admin reads were denied with code 13. |
| Restored inventory | Both authorized application collections absent, zero documents and zero indexes, consistent with the recorded snapshot stage. |
| Application reads | Diagram-filtered event and audit queries with chronological ordering returned empty results. No positive record lookup or restored API replay was possible. |
| Source safety | Same live MongoDB container and volume mappings before and after. Both collections stayed empty. All four event and three audit index definitions matched. Backend, frontend and MongoDB stayed healthy at both checks. |
| Shutdown | Retry stopped with exit 0 before separately approved cleanup. |

Live SHA-256 fingerprints covered name-sorted index definitions followed by
documents ordered by _id, serialized as non-relaxed Extended JSON. Both readings matched.

- events — `443b05f01aab56877ff3c46217164d2db272047cf3fac79b4dd9be6e148db968`
- audit_records — `30f09124e4d229e5b305caff064d82d232fd4e870c577b196e8eb28c73ace6ba`

## Populated cold restore — 1 January 2027

The [cold restore script](mongodb/test-cold-restore.sh) ran in a network-disabled
container with separate fresh source and target volumes. The source shut down
cleanly before archiving. SHA-256 verification and tar comparison passed.
The 210,216,960-byte archive had SHA-256
`0d789b097576e70368e9f903af444b53300a44ba9b704e6fb62290e860d21d41`.
Extraction through target readiness took 1,562 ms on this machine.

| Collection | Documents | Indexes | Query rows | Matching SHA-256 before and after |
|---|---:|---:|---:|---|
| audit_records | 3 | 3 | 2 | c669d05bca448988432dfe9a6aa0e9f5d04a43906c7205322387449f0c8080a7 |
| events | 3 | 4 | 2 | 02ef5019781822da20d67b592c7801aea2259c7c5f9c441af82ff9bd90d2dbba |

Each digest covers ordered documents, index definitions and diagram-filtered
rows sorted by timestamp and identifier. Both queries excluded a control row.
These are synthetic MongoDB fixtures. Production-scale recovery time and
application-level replay against restored production data remain untested.
The test container exited successfully. Retain its volumes pending approval.

To repeat from PowerShell, use a new name each time. The two image mount
points serve as independent storage for sequential standalone servers.

```powershell
$img = 'mongo@sha256:409c6c0c62512e19f2b24460e17d5114ed147d555ef4b782d72c902cb816c81c'
$name = 'docsync-cold-' + [guid]::NewGuid().ToString('N')
Get-Content -Raw docker/mongodb/test-cold-restore.sh | docker run --name $name --network none --pull never -i -v "${name}-source:/data/db" -v "${name}-target:/data/configdb" --entrypoint bash $img -c "set -o pipefail; tr -d '\r' | bash -se"
if ($LASTEXITCODE) { throw 'Cold restore failed' }
```

## Git and prior cleanup

After successful `git fetch origin`, branch `increment/01-dockerization` and
its upstream both pointed to `0dc7dde4cc46f9366f614b9b63c51ca314f2c1f7`
(0 ahead, 0 behind) before the recovery evidence commit.
Earlier integration results are historical. The full suite was not rerun here.

After separate approval, we verified container IDs, stopped state and exclusive
volume attachments. We removed `docsync-restore-v020` and `docsync-restore-v020-b`,
plus `docsync-restore-data-v020`, `docsync-restore-config-v020` and their
respective `-b` counterparts. All three live services remained healthy.
The live MongoDB container ID and both volume mappings were unchanged.
