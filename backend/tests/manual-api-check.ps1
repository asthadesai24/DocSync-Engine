# Manual API check against a running backend (npm run dev, port 5000).
# Not part of `npm test` — that runs the automated node:test suite.
#
# Uses curl.exe rather than Invoke-WebRequest: Windows PowerShell 5.1 throws on
# non-2xx responses and its exception stream does not reliably surface the body,
# which is exactly what we need to see for 400 and 404 cases.

$base = 'http://localhost:5000'
$tmp = Join-Path $env:TEMP 'doc-recon-manual-check'
New-Item -ItemType Directory -Force -Path $tmp | Out-Null

function Invoke-Check {
  param(
    [string]$Label,
    [string]$Method = 'POST',
    [string]$Path = '/events',
    [string]$Json
  )
  Write-Output '=============================================='
  Write-Output $Label
  Write-Output '=============================================='

  $args = @('-s', '-w', "`nHTTP %{http_code}", '-X', $Method, "$base$Path")
  if ($PSBoundParameters.ContainsKey('Json')) {
    # Write the body to a file so PowerShell quoting cannot mangle the JSON.
    $file = Join-Path $tmp 'body.json'
    $Json | Out-File -FilePath $file -Encoding ascii
    $args += @('-H', 'Content-Type: application/json', '--data-binary', "@$file")
  }

  & curl.exe @args
  Write-Output ''
  Write-Output ''
}

$test1 = @'
{
  "eventId": "evt-001",
  "eventType": "diagram_edit",
  "id": "diagram-001",
  "diagram_json": {
    "nodes": ["A", "B"],
    "edges": [["A", "B"]]
  },
  "timestamp": "2026-08-16T10:00:00.000Z",
  "source": "user"
}
'@

$test2 = @'
{
  "eventId": "evt-002",
  "eventType": "ai_explanation",
  "diagram_id": "diagram-001",
  "explanation_text": "A connects to B.",
  "timestamp": "2026-08-16T10:01:00.000Z",
  "source": "ai"
}
'@

$test3 = @'
{
  "eventId": "evt-003",
  "eventType": "system_event",
  "event_type": "deployment",
  "related_diagram_id": "diagram-001",
  "timestamp": "2026-08-16T10:02:00.000Z",
  "changes": {
    "deployment": "v2"
  },
  "source": "system"
}
'@

$invalid = @'
{
  "eventType": "diagram_edit",
  "id": "diagram-001",
  "timestamp": "not-a-date",
  "source": "robot"
}
'@

Invoke-Check -Label 'TEST 1 - diagram_edit (evt-001) expect 201'          -Json $test1
Invoke-Check -Label 'TEST 2 - ai_explanation (evt-002) expect 201'        -Json $test2
Invoke-Check -Label 'TEST 3 - system_event (evt-003) expect 201'          -Json $test3
Invoke-Check -Label 'TEST 4 - resubmit evt-001, expect 200 duplicate'     -Json $test1
Invoke-Check -Label 'TEST 5 - invalid event, expect 400 with details'     -Json $invalid
Invoke-Check -Label 'TEST 6 - GET /events/diagram-001'   -Method GET    -Path '/events/diagram-001'
Invoke-Check -Label 'TEST 7 - PUT must not exist'        -Method PUT    -Path '/events/evt-001'
Invoke-Check -Label 'TEST 8 - DELETE must not exist'     -Method DELETE -Path '/events/evt-001'
Invoke-Check -Label 'TEST 9 - GET /api/v1/health'        -Method GET    -Path '/api/v1/health'

Remove-Item $tmp -Recurse -Force
