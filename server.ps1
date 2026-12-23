# Novel Studio Server v3.0 (Windows PowerShell 5.1 Non-Blocking Multi-Threaded HTTP Server)
param(
    [int]$Port = 3888
)

$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$RootDir     = Split-Path -Parent $MyInvocation.MyCommand.Path
$PublicDir   = Join-Path $RootDir 'public'
$DataDir     = Join-Path $RootDir 'data'
$ProjectsDir = Join-Path $DataDir 'projects'
$HistoryDir  = Join-Path $DataDir 'history'
$ExportsDir  = Join-Path $DataDir 'exports'
$BackupsDir  = Join-Path $DataDir 'backups'

foreach ($d in @($PublicDir, $DataDir, $ProjectsDir, $HistoryDir, $ExportsDir, $BackupsDir)) {
    if (-not (Test-Path -LiteralPath $d)) {
        New-Item -ItemType Directory -Path $d -Force | Out-Null
    }
}

$ProjectLocks = New-Object 'System.Collections.Concurrent.ConcurrentDictionary[string, object]'

$RequestHandler = {
    param(
        [System.Net.HttpListenerContext]$Context,
        [string]$PublicDir,
        [string]$DataDir,
        [string]$ProjectsDir,
        [string]$HistoryDir,
        [string]$ExportsDir,
        [string]$BackupsDir,
        [System.Collections.Concurrent.ConcurrentDictionary[string, object]]$ProjectLocks
    )

    $ErrorActionPreference = 'Stop'
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    $Utf8NoBom = New-Object System.Text.UTF8Encoding($false)

    function Sanitize-Id([string]$RawId) {
        if ([string]::IsNullOrWhiteSpace($RawId)) { return '' }
        return ($RawId -replace '[^a-zA-Z0-9_-]', '')
    }

    function Get-ProjectLock([string]$ProjId) {
        return $ProjectLocks.GetOrAdd($ProjId, (New-Object object))
    }

    function Get-MimeType([string]$Path) {
        $ext = [System.IO.Path]::GetExtension($Path).ToLowerInvariant()
        switch ($ext) {
            '.html' { return 'text/html; charset=utf-8' }
            '.css'  { return 'text/css; charset=utf-8' }
            '.js'   { return 'application/javascript; charset=utf-8' }
            '.json' { return 'application/json; charset=utf-8' }
            '.svg'  { return 'image/svg+xml' }
            '.png'  { return 'image/png' }
            '.jpg'  { return 'image/jpeg' }
            '.ico'  { return 'image/x-icon' }
            '.md'   { return 'text/markdown; charset=utf-8' }
            default { return 'application/octet-stream' }
        }
    }

    function Send-Bytes($Response, [byte[]]$Bytes, [string]$ContentType, [int]$StatusCode = 200) {
        $Response.StatusCode = $StatusCode
        $Response.ContentType = $ContentType
        $Response.Headers['Cache-Control'] = 'no-store'
        $Response.ContentLength64 = $Bytes.Length
        $Response.OutputStream.Write($Bytes, 0, $Bytes.Length)
        $Response.OutputStream.Close()
    }

    function Send-Json($Response, $Obj, [int]$StatusCode = 200) {
        $json = if ($Obj -is [string]) { $Obj } else { ConvertTo-Json -InputObject $Obj -Depth 20 -Compress }
        $bytes = $Utf8NoBom.GetBytes($json)
        Send-Bytes $Response $bytes 'application/json; charset=utf-8' $StatusCode
    }

    function Read-BodyUtf8($Request) {
        $reader = New-Object System.IO.StreamReader($Request.InputStream, [System.Text.Encoding]::UTF8)
        $text = $reader.ReadToEnd()
        $reader.Close()
        return $text
    }

    function Write-TextAtomic([string]$Path, [string]$Content) {
        $dir = Split-Path -Parent $Path
        if (-not (Test-Path -LiteralPath $dir)) {
            New-Item -ItemType Directory -Path $dir -Force | Out-Null
        }
        $tmp = "$Path.$([Guid]::NewGuid().ToString('N')).tmp"
        [System.IO.File]::WriteAllText($tmp, $Content, $Utf8NoBom)
        if (Test-Path -LiteralPath $Path) {
            try {
                [System.IO.File]::Replace($tmp, $Path, $null)
            } catch {
                Move-Item -LiteralPath $tmp -Destination $Path -Force
            }
        } else {
            Move-Item -LiteralPath $tmp -Destination $Path -Force
        }
    }

    function Backup-ProjectFile([string]$ProjId, [string]$ProjPath) {
        if (-not (Test-Path -LiteralPath $ProjPath)) { return }
        $targetDir = Join-Path $BackupsDir $ProjId
        if (-not (Test-Path -LiteralPath $targetDir)) {
            New-Item -ItemType Directory -Path $targetDir -Force | Out-Null
        }
        $ts = (Get-Date).ToString('yyyyMMdd_HHmmss_fff')
        $dest = Join-Path $targetDir "backup_$ts.json"
        Copy-Item -LiteralPath $ProjPath -Destination $dest -Force

        $backups = @(Get-ChildItem -LiteralPath $targetDir -Filter 'backup_*.json' -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending)
        if ($backups.Count -gt 20) {
            $backups | Select-Object -Skip 20 | Remove-Item -Force -ErrorAction SilentlyContinue
        }
    }

    function Normalize-FinishReason([string]$Reason) {
        if ([string]::IsNullOrWhiteSpace($Reason)) { return 'stop' }
        $r = $Reason.Trim().ToLowerInvariant()
        if ($r -eq 'max_tokens' -or $r -eq 'length') { return 'length' }
        return $r
    }

    function Extract-WebExceptionInfo([System.Net.WebException]$WebEx) {
        $code = 502
        $errBody = $WebEx.Message
        if ($null -ne $WebEx.Response) {
            try {
                $httpResp = [System.Net.HttpWebResponse]$WebEx.Response
                $code = [int]$httpResp.StatusCode
                $sr = New-Object System.IO.StreamReader($httpResp.GetResponseStream(), [System.Text.Encoding]::UTF8)
                $rawBody = $sr.ReadToEnd()
                $sr.Close()
                if (-not [string]::IsNullOrWhiteSpace($rawBody)) {
                    $errBody = "$($WebEx.Message) $rawBody"
                }
            } catch {}
        }
        return @{ statusCode = $code; message = $errBody }
    }

    function Strip-ThinkTags([string]$Text) {
        if ([string]::IsNullOrEmpty($Text)) { return '' }
        $cleaned = [regex]::Replace($Text, '(?is)<(think|thought|thinking|reasoning)>.*?</\1>\s*', '')
        $cleaned = [regex]::Replace($cleaned, '(?is)^.*?</(think|thought|thinking|reasoning)>\s*', '')
        return $cleaned
    }

    function Extract-OpenAiChoiceText($Choice) {
        if ($null -eq $Choice) { return '' }
        $raw = $null
        if ($null -ne $Choice.message -and $null -ne $Choice.message.content) {
            $raw = $Choice.message.content
        } elseif ($null -ne $Choice.delta -and $null -ne $Choice.delta.content) {
            $raw = $Choice.delta.content
        } elseif ($null -ne $Choice.delta -and $null -ne $Choice.delta.text) {
            $raw = $Choice.delta.text
        } elseif ($null -ne $Choice.text) {
            $raw = $Choice.text
        }
        if ($null -eq $raw) { return '' }
        if ($raw -is [string]) { return $raw }
        if ($raw -is [System.Array]) {
            return (($raw | ForEach-Object {
                if ($_ -is [string]) { $_ }
                elseif ($null -ne $_.text) { [string]$_.text }
                else { '' }
            }) -join '')
        }
        return [string]$raw
    }

    function Extract-UpstreamError($ParsedObj) {
        if ($null -eq $ParsedObj -or $null -eq $ParsedObj.error) { return $null }
        if ($ParsedObj.error -is [string]) { return $ParsedObj.error }
        if ($ParsedObj.error.message) { return [string]$ParsedObj.error.message }
        return (ConvertTo-Json -InputObject $ParsedObj.error -Depth 5 -Compress)
    }

    function Build-UpstreamRequest($Payload, [bool]$StreamMode = $false, [int]$TimeoutMs = 180000, [hashtable]$CompatOpts = $null) {
        if ($null -eq $CompatOpts) { $CompatOpts = @{} }
        $provider     = if ($Payload.provider) { [string]$Payload.provider } else { 'openai' }
        $baseUrl      = ([string]$Payload.baseUrl).TrimEnd('/')
        $apiKey       = if ($null -ne $Payload.apiKey) { [string]$Payload.apiKey } else { '' }
        $model        = ([string]$Payload.model).Trim()
        $systemPrompt = if ($Payload.systemPrompt) { [string]$Payload.systemPrompt } else { '' }
        $userPrompt   = if ($null -ne $Payload.userPrompt) { [string]$Payload.userPrompt } else { '' }
        $hasTemp      = ($null -ne $Payload.temperature)
        $temperature  = if ($hasTemp) { [double]$Payload.temperature } else { 0.6 }
        $maxTokens    = if ($null -ne $Payload.maxTokens) { [int]$Payload.maxTokens } else { 4096 }
        $thinkingLevel = if ($Payload.thinkingLevel) { ([string]$Payload.thinkingLevel).Trim().ToLowerInvariant() } else { '' }
        $presencePenalty = if ($null -ne $Payload.presencePenalty) { [double]$Payload.presencePenalty } else { 0.0 }
        $frequencyPenalty = if ($null -ne $Payload.frequencyPenalty) { [double]$Payload.frequencyPenalty } else { 0.0 }

        $omitTemp = [bool]$CompatOpts['omitTemp'] -or (-not $hasTemp)
        $omitPenalty = [bool]$CompatOpts['omitPenalty']
        $useMaxCompletionTokens = [bool]$CompatOpts['useMaxCompletionTokens']

        if ([string]::IsNullOrWhiteSpace($baseUrl) -or [string]::IsNullOrWhiteSpace($model)) {
            throw 'Missing baseUrl or model in LLM request.'
        }

        if ($provider -eq 'gemini' -and $baseUrl -match '/openai(/|$)') {
            $provider = 'openai'
        }

        if ($provider -eq 'anthropic') {
            $url = if ($baseUrl -match '/v1/messages$') { $baseUrl } else { "$baseUrl/v1/messages" }
            $reqObj = @{
                model      = $model
                max_tokens = $maxTokens
                messages   = @(@{ role = 'user'; content = $userPrompt })
            }
            if (-not $omitTemp) { $reqObj['temperature'] = $temperature }
            if ($StreamMode) { $reqObj['stream'] = $true }
            if (-not [string]::IsNullOrWhiteSpace($systemPrompt)) {
                $reqObj['system'] = $systemPrompt
            }
            $reqBody = ConvertTo-Json -InputObject $reqObj -Depth 10 -Compress
            $httpReq = [System.Net.HttpWebRequest]::Create($url)
            $httpReq.Method = 'POST'
            $httpReq.ContentType = 'application/json; charset=utf-8'
            $httpReq.UserAgent = 'NovelStudio/3.1'
            $httpReq.AutomaticDecompression = [System.Net.DecompressionMethods]::GZip -bor [System.Net.DecompressionMethods]::Deflate
            $httpReq.Timeout = $TimeoutMs
            $httpReq.ReadWriteTimeout = $TimeoutMs
            $httpReq.Headers['x-api-key'] = $apiKey
            $httpReq.Headers['anthropic-version'] = '2023-06-01'
        } elseif ($provider -eq 'gemini') {
            $baseUrl = $baseUrl -replace '/models$', ''
            $model = $model -replace '^models/', ''
            $isOfficialGemini = ($baseUrl -like '*generativelanguage.googleapis.com*')
            $endpoint = if ($StreamMode) { 'streamGenerateContent?alt=sse' } else { 'generateContent' }
            $url = "$baseUrl/models/${model}:$endpoint"
            if (-not $isOfficialGemini -and -not [string]::IsNullOrWhiteSpace($apiKey)) {
                $sep = if ($url.Contains('?')) { '&' } else { '?' }
                $url = "${url}${sep}key=$([Uri]::EscapeDataString($apiKey))"
            }
            $genConfig = @{ maxOutputTokens = $maxTokens }
            if ($model -match '^gemini-4') {
                # Gemini 4 family ignores temperature/top_p/top_k and uses thinkingConfig.thinkingLevel
                $lvl = if ($thinkingLevel -in @('low', 'medium', 'high', 'xhigh')) { $thinkingLevel } else { 'high' }
                $genConfig['thinkingConfig'] = @{ thinkingLevel = $lvl }
            } elseif (-not $omitTemp) {
                $genConfig['temperature'] = $temperature
            }
            $reqObj = @{
                contents         = @(@{ role = 'user'; parts = @(@{ text = $userPrompt }) })
                generationConfig = $genConfig
            }
            if (-not [string]::IsNullOrWhiteSpace($systemPrompt)) {
                $reqObj['systemInstruction'] = @{ parts = @(@{ text = $systemPrompt }) }
            }
            $reqBody = ConvertTo-Json -InputObject $reqObj -Depth 10 -Compress
            $httpReq = [System.Net.HttpWebRequest]::Create($url)
            $httpReq.Method = 'POST'
            $httpReq.ContentType = 'application/json; charset=utf-8'
            $httpReq.UserAgent = 'NovelStudio/3.1'
            $httpReq.AutomaticDecompression = [System.Net.DecompressionMethods]::GZip -bor [System.Net.DecompressionMethods]::Deflate
            $httpReq.Timeout = $TimeoutMs
            $httpReq.ReadWriteTimeout = $TimeoutMs
            if ($isOfficialGemini -and -not [string]::IsNullOrWhiteSpace($apiKey)) {
                $httpReq.Headers['x-goog-api-key'] = $apiKey
            }
        } else {
            $url = if ($baseUrl -match '/chat/completions$') { $baseUrl } else { "$baseUrl/chat/completions" }
            $msgs = @()
            if (-not [string]::IsNullOrWhiteSpace($systemPrompt)) {
                $msgs += @{ role = 'system'; content = $systemPrompt }
            }
            $msgs += @{ role = 'user'; content = $userPrompt }
            # Models known to reject custom temperature / penalty parameters (o-series, gpt-5, kimi-k2.5/k3/3.x)
            $isTempLockedModel = ($model -match '(?i)^o[134](-|$)|^gpt-5|kimi[-_]?k?2\.5|kimi[-_]?k?3')
            $reqObj = @{
                model    = $model
                messages = $msgs
            }
            if ($useMaxCompletionTokens) {
                $reqObj['max_completion_tokens'] = $maxTokens
            } else {
                $reqObj['max_tokens'] = $maxTokens
            }
            if (-not $isTempLockedModel -and -not $omitTemp) {
                $reqObj['temperature'] = $temperature
            }
            if (-not $isTempLockedModel -and -not $omitPenalty) {
                if ($presencePenalty -gt 0) { $reqObj['presence_penalty'] = [Math]::Min(2.0, $presencePenalty) }
                if ($frequencyPenalty -gt 0) { $reqObj['frequency_penalty'] = [Math]::Min(2.0, $frequencyPenalty) }
            }
            if ($StreamMode) { $reqObj['stream'] = $true }
            $reqBody = ConvertTo-Json -InputObject $reqObj -Depth 10 -Compress
            $httpReq = [System.Net.HttpWebRequest]::Create($url)
            $httpReq.Method = 'POST'
            $httpReq.ContentType = 'application/json; charset=utf-8'
            $httpReq.UserAgent = 'NovelStudio/3.1'
            $httpReq.AutomaticDecompression = [System.Net.DecompressionMethods]::GZip -bor [System.Net.DecompressionMethods]::Deflate
            $httpReq.Timeout = $TimeoutMs
            $httpReq.ReadWriteTimeout = $TimeoutMs
            if (-not [string]::IsNullOrWhiteSpace($apiKey)) {
                $httpReq.Headers['Authorization'] = "Bearer $apiKey"
            }
        }

        $reqBytes = $Utf8NoBom.GetBytes($reqBody)
        $httpReq.ContentLength = $reqBytes.Length
        $reqStream = $httpReq.GetRequestStream()
        $reqStream.Write($reqBytes, 0, $reqBytes.Length)
        $reqStream.Close()

        return @{ httpReq = $httpReq; provider = $provider; model = $model }
    }

    function Invoke-UpstreamWithCompatRetry($Payload, [bool]$StreamMode = $false, [int]$TimeoutMs = 180000) {
        $built = Build-UpstreamRequest $Payload $StreamMode $TimeoutMs @{}
        try {
            $resp = $built.httpReq.GetResponse()
            return @{ built = $built; resp = $resp }
        } catch [System.Net.WebException] {
            $info = Extract-WebExceptionInfo $_.Exception
            if ($info.statusCode -eq 400 -and ($info.message -match '(?i)temperature|presence_penalty|frequency_penalty|max_tokens|max_completion_tokens|not supported|unsupported')) {
                $retryOpts = @{
                    omitTemp               = $true
                    omitPenalty            = $true
                    useMaxCompletionTokens = ($info.message -match '(?i)max_completion_tokens')
                }
                $built2 = Build-UpstreamRequest $Payload $StreamMode $TimeoutMs $retryOpts
                $resp2 = $built2.httpReq.GetResponse()
                return @{ built = $built2; resp = $resp2 }
            }
            throw
        }
    }

    function Ensure-ProjectArrays($ProjObj) {
        if ($null -eq $ProjObj.chapters) {
            Add-Member -InputObject $ProjObj -NotePropertyName chapters -NotePropertyValue @() -Force
        } else {
            Add-Member -InputObject $ProjObj -NotePropertyName chapters -NotePropertyValue @($ProjObj.chapters) -Force
        }
        if ($null -eq $ProjObj.codex) {
            Add-Member -InputObject $ProjObj -NotePropertyName codex -NotePropertyValue @() -Force
        } else {
            Add-Member -InputObject $ProjObj -NotePropertyName codex -NotePropertyValue @($ProjObj.codex) -Force
        }
        if ($null -eq $ProjObj.foreshadowing) {
            Add-Member -InputObject $ProjObj -NotePropertyName foreshadowing -NotePropertyValue @() -Force
        } else {
            Add-Member -InputObject $ProjObj -NotePropertyName foreshadowing -NotePropertyValue @($ProjObj.foreshadowing) -Force
        }
    }

    $req = $Context.Request
    $res = $Context.Response
    $path = $req.Url.AbsolutePath
    $method = $req.HttpMethod.ToUpperInvariant()

    try {
        # GET /api/health
        if ($path -eq '/api/health' -and $method -eq 'GET') {
            Send-Json $res @{
                ok          = $true
                port        = $req.Url.Port
                dataDir     = $DataDir
                concurrency = 'runspace-pool'
                version     = '3.0'
            }
            return
        }

        # GET /api/projects (with broken file diagnostics)
        if ($path -eq '/api/projects' -and $method -eq 'GET') {
            $list = @()
            $broken = @()
            $files = @(Get-ChildItem -LiteralPath $ProjectsDir -Filter '*.json' -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending)
            foreach ($f in $files) {
                try {
                    $raw = [System.IO.File]::ReadAllText($f.FullName, [System.Text.Encoding]::UTF8)
                    $p = $raw | ConvertFrom-Json
                    if ($null -eq $p -or [string]::IsNullOrWhiteSpace([string]$p.id)) {
                        throw 'Missing project id field'
                    }
                    $activeChs = @()
                    if ($p.chapters) {
                        $activeChs = @($p.chapters | Where-Object { -not $_.isDeleted })
                    }
                    $totalWords = 0
                    $finalCount = 0
                    $pubCount = 0
                    foreach ($ch in $activeChs) {
                        if ($ch.content) {
                            $totalWords += ([string]$ch.content -replace '\s+', '').Length
                        }
                        if ($ch.status -eq 'final') { $finalCount++ }
                        elseif ($ch.status -eq 'published') { $pubCount++ }
                    }
                    $revVal = if ($null -ne $p.rev) { [int]$p.rev } else { 0 }
                    $list += @{
                        id             = [string]$p.id
                        title          = [string]$p.title
                        author         = if ($p.author) { [string]$p.author } else { '' }
                        genre          = [string]$p.genre
                        targetWords    = [string]$p.targetWords
                        highConcept    = if ($p.outline -and $p.outline.highConcept) { [string]$p.outline.highConcept } else { '' }
                        updatedAt      = [string]$p.updatedAt
                        rev            = $revVal
                        chapterCount   = $activeChs.Count
                        totalWords     = $totalWords
                        finalCount     = $finalCount
                        publishedCount = $pubCount
                    }
                } catch {
                    $broken += @{
                        file  = $f.Name
                        error = $_.Exception.Message
                    }
                }
            }
            Send-Json $res @{ ok = $true; projects = @($list); broken = @($broken) }
            return
        }

        # GET /api/projects/:id/full-export (bundles project + all chapter history snapshots)
        if ($path -match '^/api/projects/([^/]+)/full-export$' -and $method -eq 'GET') {
            $projId = Sanitize-Id $Matches[1]
            if ([string]::IsNullOrWhiteSpace($projId)) {
                Send-Json $res @{ ok = $false; error = 'Invalid project id' } 400
                return
            }
            $projPath = Join-Path $ProjectsDir "$projId.json"
            if (-not (Test-Path -LiteralPath $projPath)) {
                Send-Json $res @{ ok = $false; error = 'Project not found' } 404
                return
            }
            $lockObj = Get-ProjectLock $projId
            [System.Threading.Monitor]::Enter($lockObj)
            try {
                $raw = [System.IO.File]::ReadAllText($projPath, [System.Text.Encoding]::UTF8)
                $projObj = $raw | ConvertFrom-Json
                Ensure-ProjectArrays $projObj

                $histMap = @{}
                $projHistDir = Join-Path $HistoryDir $projId
                if (Test-Path -LiteralPath $projHistDir) {
                    $snapFiles = @(Get-ChildItem -LiteralPath $projHistDir -Filter '*.json' -ErrorAction SilentlyContinue)
                    foreach ($sf in $snapFiles) {
                        try {
                            $sRaw = ([System.IO.File]::ReadAllText($sf.FullName, [System.Text.Encoding]::UTF8)).Trim()
                            if ($sRaw) {
                                $sParsed = $sRaw | ConvertFrom-Json
                                $histMap[$sf.BaseName] = @($sParsed)
                            }
                        } catch {}
                    }
                }
                Add-Member -InputObject $projObj -NotePropertyName '_historySnapshots' -NotePropertyValue $histMap -Force
                Add-Member -InputObject $projObj -NotePropertyName '_exportedAt' -NotePropertyValue ([DateTime]::UtcNow.ToString('o')) -Force
                $outJson = ConvertTo-Json -InputObject $projObj -Depth 20 -Compress
                Send-Bytes $res ($Utf8NoBom.GetBytes($outJson)) 'application/json; charset=utf-8' 200
            } finally {
                [System.Threading.Monitor]::Exit($lockObj)
            }
            return
        }

        # PUT /api/projects/:id/chapters/:chId (per-chapter incremental save with rev locking)
        if ($path -match '^/api/projects/([^/]+)/chapters/([^/]+)$' -and $method -eq 'PUT') {
            $projId = Sanitize-Id $Matches[1]
            $chId   = Sanitize-Id $Matches[2]
            if ([string]::IsNullOrWhiteSpace($projId) -or [string]::IsNullOrWhiteSpace($chId)) {
                Send-Json $res @{ ok = $false; error = 'Invalid projectId or chapterId' } 400
                return
            }
            $body = Read-BodyUtf8 $req
            $payload = $body | ConvertFrom-Json
            $projPath = Join-Path $ProjectsDir "$projId.json"

            $lockObj = Get-ProjectLock $projId
            [System.Threading.Monitor]::Enter($lockObj)
            try {
                if (-not (Test-Path -LiteralPath $projPath)) {
                    Send-Json $res @{ ok = $false; error = 'Project not found' } 404
                    return
                }
                $diskRaw = [System.IO.File]::ReadAllText($projPath, [System.Text.Encoding]::UTF8)
                $projObj = $diskRaw | ConvertFrom-Json
                Ensure-ProjectArrays $projObj

                $diskRev = if ($null -ne $projObj.rev) { [int]$projObj.rev } else { 0 }
                $clientRev = $null
                if ($null -ne $payload.rev) {
                    $clientRev = [int]$payload.rev
                } elseif (-not [string]::IsNullOrWhiteSpace($req.Headers['X-Project-Rev'])) {
                    $clientRev = [int]$req.Headers['X-Project-Rev']
                }
                if ($null -ne $clientRev -and $clientRev -ne $diskRev) {
                    Send-Json $res @{
                        ok        = $false
                        error     = 'conflict'
                        diskRev   = $diskRev
                        clientRev = $clientRev
                        message   = '另一窗口已修改本书，请刷新后继续'
                    } 409
                    return
                }

                $targetCh = $null
                foreach ($c in $projObj.chapters) {
                    if ([string]$c.id -eq $chId) {
                        $targetCh = $c
                        break
                    }
                }
                if ($null -eq $targetCh) {
                    Send-Json $res @{ ok = $false; error = 'Chapter not found' } 404
                    return
                }

                $chData = if ($null -ne $payload.chapter) { $payload.chapter } else { $payload }
                $allowedFields = @('title', 'content', 'status', 'beatSheet', 'checklist', 'updatedAt', 'number', 'isDeleted', 'deletedAt')
                $propNames = @($chData.PSObject.Properties | ForEach-Object { $_.Name })
                foreach ($fName in $allowedFields) {
                    if ($propNames -contains $fName) {
                        Add-Member -InputObject $targetCh -NotePropertyName $fName -NotePropertyValue $chData.$fName -Force
                    }
                }

                $nowIso = [DateTime]::UtcNow.ToString('o')
                Add-Member -InputObject $targetCh -NotePropertyName updatedAt -NotePropertyValue $nowIso -Force
                Add-Member -InputObject $projObj -NotePropertyName updatedAt -NotePropertyValue $nowIso -Force
                $nextRev = $diskRev + 1
                Add-Member -InputObject $projObj -NotePropertyName rev -NotePropertyValue $nextRev -Force

                Backup-ProjectFile $projId $projPath
                $outJson = ConvertTo-Json -InputObject $projObj -Depth 20 -Compress
                Write-TextAtomic $projPath $outJson

                Send-Json $res @{
                    ok        = $true
                    id        = $projId
                    chapterId = $chId
                    rev       = $nextRev
                    updatedAt = $nowIso
                }
            } finally {
                [System.Threading.Monitor]::Exit($lockObj)
            }
            return
        }

        # POST /api/projects/:id/snapshots
        if ($path -match '^/api/projects/([^/]+)/snapshots$' -and $method -eq 'POST') {
            $projId = Sanitize-Id $Matches[1]
            $body = Read-BodyUtf8 $req
            $payload = $body | ConvertFrom-Json
            $chId = Sanitize-Id ([string]$payload.chapterId)
            if ([string]::IsNullOrWhiteSpace($projId) -or [string]::IsNullOrWhiteSpace($chId)) {
                Send-Json $res @{ ok = $false; error = 'Invalid projectId or chapterId' } 400
                return
            }

            $lockObj = Get-ProjectLock $projId
            [System.Threading.Monitor]::Enter($lockObj)
            try {
                $projHistDir = Join-Path $HistoryDir $projId
                if (-not (Test-Path -LiteralPath $projHistDir)) {
                    New-Item -ItemType Directory -Path $projHistDir -Force | Out-Null
                }
                $histFile = Join-Path $projHistDir "$chId.json"
                $snaps = @()
                if (Test-Path -LiteralPath $histFile) {
                    try {
                        $existing = [System.IO.File]::ReadAllText($histFile, [System.Text.Encoding]::UTF8) | ConvertFrom-Json
                        $snaps = @($existing)
                    } catch { $snaps = @() }
                }
                $contentStr = if ($null -ne $payload.content) { [string]$payload.content } else { '' }
                $wordCount = ($contentStr -replace '\s+', '').Length
                $newSnap = @{
                    id        = 'snap-' + [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
                    createdAt = [DateTime]::UtcNow.ToString('o')
                    reason    = if ($payload.reason) { [string]$payload.reason } else { '手动快照' }
                    title     = if ($payload.title) { [string]$payload.title } else { '' }
                    wordCount = $wordCount
                    content   = $contentStr
                }
                $skipDup = $false
                if ($snaps.Count -gt 0 -and $snaps[0].content -eq $contentStr -and $snaps[0].title -eq $newSnap.title -and ($newSnap.reason -eq '手动保存' -or $newSnap.reason -eq '手动快照')) {
                    $skipDup = $true
                }
                if (-not $skipDup) {
                    $merged = @($newSnap) + $snaps
                    if ($merged.Count -gt 30) { $merged = $merged[0..29] }
                    $outJson = ConvertTo-Json -InputObject @($merged) -Depth 10 -Compress
                    if ($outJson.Trim().StartsWith('{')) { $outJson = "[$outJson]" }
                    Write-TextAtomic $histFile $outJson
                    Send-Json $res @{ ok = $true; count = $merged.Count; saved = $true }
                } else {
                    Send-Json $res @{ ok = $true; count = $snaps.Count; saved = $false }
                }
            } finally {
                [System.Threading.Monitor]::Exit($lockObj)
            }
            return
        }

        # GET /api/projects/:id/snapshots/:chId
        if ($path -match '^/api/projects/([^/]+)/snapshots/([^/]+)$' -and $method -eq 'GET') {
            $projId = Sanitize-Id $Matches[1]
            $chId   = Sanitize-Id $Matches[2]
            $histFile = Join-Path (Join-Path $HistoryDir $projId) "$chId.json"
            if (-not (Test-Path -LiteralPath $histFile)) {
                Send-Json $res @{ ok = $true; snapshots = @() }
                return
            }
            $raw = ([System.IO.File]::ReadAllText($histFile, [System.Text.Encoding]::UTF8)).Trim()
            if ($raw.StartsWith('{')) { $raw = "[$raw]" }
            Send-Bytes $res ($Utf8NoBom.GetBytes("{`"ok`":true,`"snapshots`":$raw}")) 'application/json; charset=utf-8' 200
            return
        }

        # GET / PUT / POST / DELETE /api/projects/:id
        if ($path -match '^/api/projects/([^/]+)$') {
            $projId = Sanitize-Id $Matches[1]
            if ([string]::IsNullOrWhiteSpace($projId)) {
                Send-Json $res @{ ok = $false; error = 'Invalid project id' } 400
                return
            }
            $projPath = Join-Path $ProjectsDir "$projId.json"

            if ($method -eq 'GET') {
                if (-not (Test-Path -LiteralPath $projPath)) {
                    Send-Json $res @{ ok = $false; error = 'Project not found' } 404
                    return
                }
                $raw = [System.IO.File]::ReadAllText($projPath, [System.Text.Encoding]::UTF8)
                $pObj = $raw | ConvertFrom-Json
                if ($null -eq $pObj.rev) {
                    Add-Member -InputObject $pObj -NotePropertyName rev -NotePropertyValue 0 -Force
                }
                Ensure-ProjectArrays $pObj
                $outJson = ConvertTo-Json -InputObject $pObj -Depth 20 -Compress
                Send-Bytes $res ($Utf8NoBom.GetBytes($outJson)) 'application/json; charset=utf-8' 200
                return
            }

            if ($method -eq 'PUT' -or $method -eq 'POST') {
                $body = Read-BodyUtf8 $req
                $parsed = $body | ConvertFrom-Json
                if (-not $parsed.id) {
                    Send-Json $res @{ ok = $false; error = 'Missing project id in payload' } 400
                    return
                }
                $forceOverwrite = ($req.QueryString['force'] -eq '1')
                $lockObj = Get-ProjectLock $projId
                [System.Threading.Monitor]::Enter($lockObj)
                try {
                    $diskExists = Test-Path -LiteralPath $projPath
                    $diskRev = 0
                    if ($diskExists) {
                        try {
                            $oldObj = [System.IO.File]::ReadAllText($projPath, [System.Text.Encoding]::UTF8) | ConvertFrom-Json
                            if ($null -ne $oldObj.rev) { $diskRev = [int]$oldObj.rev }
                        } catch {}
                    }

                    $clientRev = $null
                    if ($null -ne $parsed.rev) {
                        $clientRev = [int]$parsed.rev
                    } elseif (-not [string]::IsNullOrWhiteSpace($req.Headers['X-Project-Rev'])) {
                        $clientRev = [int]$req.Headers['X-Project-Rev']
                    }

                    if ($diskExists -and (-not $forceOverwrite) -and ($null -ne $clientRev) -and ($clientRev -ne $diskRev)) {
                        Send-Json $res @{
                            ok        = $false
                            error     = 'conflict'
                            diskRev   = $diskRev
                            clientRev = $clientRev
                            message   = '另一窗口已修改本书，请刷新后继续'
                        } 409
                        return
                    }

                    $nextRev = $diskRev + 1
                    Add-Member -InputObject $parsed -NotePropertyName rev -NotePropertyValue $nextRev -Force
                    Ensure-ProjectArrays $parsed

                    # Restore bundled history snapshots if present during full-backup import
                    if ($null -ne $parsed._historySnapshots) {
                        $projHistDir = Join-Path $HistoryDir $projId
                        if (-not (Test-Path -LiteralPath $projHistDir)) {
                            New-Item -ItemType Directory -Path $projHistDir -Force | Out-Null
                        }
                        foreach ($prop in $parsed._historySnapshots.PSObject.Properties) {
                            $cId = Sanitize-Id $prop.Name
                            if (-not [string]::IsNullOrWhiteSpace($cId)) {
                                $sJson = ConvertTo-Json -InputObject @($prop.Value) -Depth 10 -Compress
                                if ($sJson.Trim().StartsWith('{')) { $sJson = "[$sJson]" }
                                Write-TextAtomic (Join-Path $projHistDir "$cId.json") $sJson
                            }
                        }
                        $parsed.PSObject.Properties.Remove('_historySnapshots')
                        $parsed.PSObject.Properties.Remove('_exportedAt')
                    }

                    if ($diskExists) {
                        Backup-ProjectFile $projId $projPath
                    }
                    $saveJson = ConvertTo-Json -InputObject $parsed -Depth 20 -Compress
                    Write-TextAtomic $projPath $saveJson
                    Send-Json $res @{ ok = $true; id = $projId; rev = $nextRev }
                } finally {
                    [System.Threading.Monitor]::Exit($lockObj)
                }
                return
            }

            if ($method -eq 'DELETE') {
                $cleanup = ($req.QueryString['cleanup'] -eq '1')
                $lockObj = Get-ProjectLock $projId
                [System.Threading.Monitor]::Enter($lockObj)
                try {
                    if (Test-Path -LiteralPath $projPath) {
                        Backup-ProjectFile $projId $projPath
                        Remove-Item -LiteralPath $projPath -Force
                    }
                    if ($cleanup) {
                        $pH = Join-Path $HistoryDir $projId
                        $pE = Join-Path $ExportsDir $projId
                        if (Test-Path -LiteralPath $pH) { Remove-Item -LiteralPath $pH -Recurse -Force }
                        if (Test-Path -LiteralPath $pE) { Remove-Item -LiteralPath $pE -Recurse -Force }
                    }
                    Send-Json $res @{ ok = $true; id = $projId; cleaned = $cleanup }
                } finally {
                    [System.Threading.Monitor]::Exit($lockObj)
                }
                return
            }
        }

        # POST /api/export (local folder Markdown export)
        if ($path -eq '/api/export' -and $method -eq 'POST') {
            $body = Read-BodyUtf8 $req
            $payload = $body | ConvertFrom-Json
            $projId = Sanitize-Id ([string]$payload.id)
            if ([string]::IsNullOrWhiteSpace($projId)) { $projId = 'book' }
            $outDir = Join-Path $ExportsDir $projId
            if (-not (Test-Path -LiteralPath $outDir)) {
                New-Item -ItemType Directory -Path $outDir -Force | Out-Null
            }
            $chDir = Join-Path $outDir 'chapters'
            if (-not (Test-Path -LiteralPath $chDir)) {
                New-Item -ItemType Directory -Path $chDir -Force | Out-Null
            }
            if ($payload.bibleMarkdown) {
                Write-TextAtomic (Join-Path $outDir 'story_bible.md') ([string]$payload.bibleMarkdown)
            }
            $count = 0
            if ($payload.chapters) {
                foreach ($ch in $payload.chapters) {
                    if ($ch.isDeleted) { continue }
                    $num = [string]$ch.number
                    if ($num.Length -lt 3) { $num = $num.PadLeft(3, '0') }
                    $fname = "ch$num.md"
                    $rawTitle = ([string]$ch.title).Trim()
                    $heading = if ($rawTitle -match '^第\s*\d+\s*章') { $rawTitle } else { "第$($ch.number)章 $rawTitle" }
                    $cleanContent = ([string]$ch.content) -replace '^\s*#\s*第\s*\d+\s*章[^\r\n]*(\r?\n)+', ''
                    $md = "# " + $heading + "`n`n" + $cleanContent
                    Write-TextAtomic (Join-Path $chDir $fname) $md
                    $count++
                }
            }
            Send-Json $res @{ ok = $true; path = $outDir; exportedChapters = $count }
            return
        }

        # POST /api/llm/test
        if ($path -eq '/api/llm/test' -and $method -eq 'POST') {
            $body = Read-BodyUtf8 $req
            $payload = $body | ConvertFrom-Json
            $testPayload = [PSCustomObject]@{
                provider      = if ($payload.provider) { $payload.provider } else { 'openai' }
                baseUrl       = $payload.baseUrl
                apiKey        = $payload.apiKey
                model         = $payload.model
                temperature   = $null
                maxTokens     = 512
                thinkingLevel = 'low'
                systemPrompt  = ''
                userPrompt    = '只回复OK两个字母'
            }
            $sw = [System.Diagnostics.Stopwatch]::StartNew()
            try {
                $inv = Invoke-UpstreamWithCompatRetry $testPayload $false 25000
                $built = $inv.built
                $httpResp = $inv.resp
                $sr = New-Object System.IO.StreamReader($httpResp.GetResponseStream(), [System.Text.Encoding]::UTF8)
                $respText = $sr.ReadToEnd()
                $sr.Close()
                $httpResp.Close()
                $sw.Stop()

                $parsed = $respText | ConvertFrom-Json
                $upErr = Extract-UpstreamError $parsed
                if ($null -ne $upErr) {
                    Send-Json $res @{ ok = $false; error = "上游返回错误：$upErr" } 502
                    return
                }
                $sample = ''
                if ($built.provider -eq 'anthropic' -and $parsed.content -and $parsed.content.Count -gt 0) {
                    $sample = [string]$parsed.content[0].text
                } elseif ($built.provider -eq 'gemini' -and $parsed.candidates -and $parsed.candidates.Count -gt 0) {
                    $cand = $parsed.candidates[0]
                    if ($cand.content -and $cand.content.parts) {
                        $visibleParts = @($cand.content.parts | Where-Object { -not $_.thought -and $null -ne $_.text })
                        $sample = ($visibleParts | ForEach-Object { [string]$_.text }) -join ''
                    }
                    if ([string]::IsNullOrWhiteSpace($sample) -and $cand.finishReason) {
                        $sample = "($([string]$cand.finishReason))"
                    }
                } elseif ($parsed.choices -and $parsed.choices.Count -gt 0) {
                    $sample = Strip-ThinkTags (Extract-OpenAiChoiceText $parsed.choices[0])
                    if ([string]::IsNullOrWhiteSpace($sample) -and $parsed.choices[0].message.reasoning_content) {
                        $sample = '(已连接·模型返回思考过程)'
                    }
                }
                Send-Json $res @{
                    ok        = $true
                    model     = $built.model
                    latencyMs = [int]$sw.ElapsedMilliseconds
                    sample    = $sample.Trim()
                }
            } catch [System.Net.WebException] {
                $info = Extract-WebExceptionInfo $_.Exception
                Send-Json $res @{ ok = $false; error = $info.message; upstreamStatus = $info.statusCode } $info.statusCode
            } catch {
                Send-Json $res @{ ok = $false; error = $_.Exception.Message } 500
            }
            return
        }

        # POST /api/llm/models (fetch live available model list from provider/custom relay)
        if ($path -eq '/api/llm/models' -and $method -eq 'POST') {
            $body = Read-BodyUtf8 $req
            $payload = $body | ConvertFrom-Json
            $provider = if ($payload.provider) { [string]$payload.provider } else { 'openai' }
            $baseUrl  = ([string]$payload.baseUrl).Trim().TrimEnd('/')
            $apiKey   = if ($null -ne $payload.apiKey) { [string]$payload.apiKey } else { '' }
            if ([string]::IsNullOrWhiteSpace($baseUrl)) {
                Send-Json $res @{ ok = $false; error = '请先填写 Base URL' } 400
                return
            }
            if ($provider -eq 'gemini' -and $baseUrl -match '/openai(/|$)') {
                $provider = 'openai'
            }
            $sw = [System.Diagnostics.Stopwatch]::StartNew()
            try {
                if ($provider -eq 'gemini') {
                    $cleanBase = $baseUrl -replace '/models$', ''
                    $isOfficialGemini = ($cleanBase -like '*generativelanguage.googleapis.com*')
                    $url = "$cleanBase/models?pageSize=100"
                    if (-not $isOfficialGemini -and -not [string]::IsNullOrWhiteSpace($apiKey)) {
                        $url = "${url}&key=$([Uri]::EscapeDataString($apiKey))"
                    }
                    $httpReq = [System.Net.HttpWebRequest]::Create($url)
                    $httpReq.Method = 'GET'
                    $httpReq.Timeout = 20000
                    $httpReq.ReadWriteTimeout = 20000
                    if ($isOfficialGemini -and -not [string]::IsNullOrWhiteSpace($apiKey)) {
                        $httpReq.Headers['x-goog-api-key'] = $apiKey
                    }
                } elseif ($provider -eq 'anthropic') {
                    $cleanBase = $baseUrl -replace '/v1/messages$', ''
                    $cleanBase = $cleanBase -replace '/v1$', ''
                    $url = "$cleanBase/v1/models"
                    $httpReq = [System.Net.HttpWebRequest]::Create($url)
                    $httpReq.Method = 'GET'
                    $httpReq.Timeout = 20000
                    $httpReq.ReadWriteTimeout = 20000
                    if (-not [string]::IsNullOrWhiteSpace($apiKey)) {
                        $httpReq.Headers['x-api-key'] = $apiKey
                    }
                    $httpReq.Headers['anthropic-version'] = '2023-06-01'
                } else {
                    $cleanBase = $baseUrl -replace '/chat/completions$', ''
                    $cleanBase = $cleanBase -replace '/completions$', ''
                    $cleanBase = $cleanBase -replace '/responses$', ''
                    $cleanBase = $cleanBase -replace '/models$', ''
                    $url = "$cleanBase/models"
                    $httpReq = [System.Net.HttpWebRequest]::Create($url)
                    $httpReq.Method = 'GET'
                    $httpReq.Timeout = 20000
                    $httpReq.ReadWriteTimeout = 20000
                    if (-not [string]::IsNullOrWhiteSpace($apiKey)) {
                        $httpReq.Headers['Authorization'] = "Bearer $apiKey"
                    }
                }

                $httpReq.UserAgent = 'NovelStudio/3.1'
                $httpReq.AutomaticDecompression = [System.Net.DecompressionMethods]::GZip -bor [System.Net.DecompressionMethods]::Deflate
                $httpResp = $httpReq.GetResponse()
                $sr = New-Object System.IO.StreamReader($httpResp.GetResponseStream(), [System.Text.Encoding]::UTF8)
                $respText = $sr.ReadToEnd()
                $sr.Close()
                $httpResp.Close()
                $sw.Stop()

                $parsed = $respText | ConvertFrom-Json
                $seen = @{}
                $items = @()
                if ($provider -eq 'gemini' -and $parsed.models) {
                    foreach ($m in $parsed.models) {
                        $rawId = ([string]$m.name) -replace '^models/', ''
                        if ([string]::IsNullOrWhiteSpace($rawId) -or $seen.ContainsKey($rawId)) { continue }
                        # Skip pure embedding/aqa models if supportedGenerationMethods is present
                        if ($m.supportedGenerationMethods -and ($m.supportedGenerationMethods -notcontains 'generateContent')) { continue }
                        $seen[$rawId] = $true
                        $lbl = if ($m.displayName) { [string]$m.displayName } else { $rawId }
                        $items += @{ id = $rawId; label = $lbl }
                    }
                } else {
                    $rawList = @()
                    if ($parsed.data) { $rawList = @($parsed.data) }
                    elseif ($parsed.models) { $rawList = @($parsed.models) }
                    elseif ($parsed -is [System.Array]) { $rawList = @($parsed) }
                    foreach ($m in $rawList) {
                        $rawId = if ($m -is [string]) { $m } elseif ($m.id) { [string]$m.id } elseif ($m.name) { [string]$m.name } else { '' }
                        $rawId = $rawId.Trim()
                        if ([string]::IsNullOrWhiteSpace($rawId) -or $seen.ContainsKey($rawId)) { continue }
                        $seen[$rawId] = $true
                        $lbl = if ($m -isnot [string] -and $m.display_name) { [string]$m.display_name } elseif ($m -isnot [string] -and $m.name -and $m.name -ne $rawId) { [string]$m.name } else { $rawId }
                        $items += @{ id = $rawId; label = $lbl }
                    }
                }
                $items = @($items | Sort-Object { $_.id })
                Send-Json $res @{
                    ok        = $true
                    models    = @($items)
                    count     = $items.Count
                    latencyMs = [int]$sw.ElapsedMilliseconds
                    endpoint  = $url
                }
            } catch [System.Net.WebException] {
                $info = Extract-WebExceptionInfo $_.Exception
                Send-Json $res @{ ok = $false; error = $info.message; upstreamStatus = $info.statusCode } $info.statusCode
            } catch {
                Send-Json $res @{ ok = $false; error = $_.Exception.Message } 500
            }
            return
        }

        # POST /api/llm/chat (non-streaming fallback)
        if ($path -eq '/api/llm/chat' -and $method -eq 'POST') {
            $body = Read-BodyUtf8 $req
            $payload = $body | ConvertFrom-Json
            try {
                $inv = Invoke-UpstreamWithCompatRetry $payload $false 180000
                $built = $inv.built
                $httpResp = $inv.resp
                $sr = New-Object System.IO.StreamReader($httpResp.GetResponseStream(), [System.Text.Encoding]::UTF8)
                $respText = $sr.ReadToEnd()
                $sr.Close()
                $httpResp.Close()

                $parsed = $respText | ConvertFrom-Json
                $upErr = Extract-UpstreamError $parsed
                if ($null -ne $upErr) {
                    Send-Json $res @{ ok = $false; error = "上游返回错误：$upErr" } 502
                    return
                }
                $content = ''
                $rawReason = 'stop'
                if ($built.provider -eq 'anthropic') {
                    if ($parsed.content -and $parsed.content.Count -gt 0) {
                        $content = ($parsed.content | ForEach-Object { $_.text }) -join "`n"
                    }
                    $rawReason = [string]$parsed.stop_reason
                } elseif ($built.provider -eq 'gemini') {
                    if ($parsed.candidates -and $parsed.candidates.Count -gt 0) {
                        $cand = $parsed.candidates[0]
                        if ($cand.content -and $cand.content.parts) {
                            $visibleParts = @($cand.content.parts | Where-Object { -not $_.thought -and $null -ne $_.text })
                            $content = ($visibleParts | ForEach-Object { [string]$_.text }) -join "`n"
                        }
                        $rawReason = [string]$cand.finishReason
                    }
                } else {
                    if ($parsed.choices -and $parsed.choices.Count -gt 0) {
                        $content = Strip-ThinkTags (Extract-OpenAiChoiceText $parsed.choices[0])
                        $rawReason = [string]$parsed.choices[0].finish_reason
                    }
                }
                Send-Json $res @{
                    ok           = $true
                    content      = $content
                    model        = $built.model
                    finishReason = Normalize-FinishReason $rawReason
                }
            } catch [System.Net.WebException] {
                $info = Extract-WebExceptionInfo $_.Exception
                Send-Json $res @{ ok = $false; error = $info.message; upstreamStatus = $info.statusCode } $info.statusCode
            } catch {
                Send-Json $res @{ ok = $false; error = $_.Exception.Message } 500
            }
            return
        }

        # POST /api/llm/stream (SSE streaming proxy)
        if ($path -eq '/api/llm/stream' -and $method -eq 'POST') {
            $body = Read-BodyUtf8 $req
            $payload = $body | ConvertFrom-Json
            $upstreamReq = $null
            $headersSent = $false
            try {
                $inv = Invoke-UpstreamWithCompatRetry $payload $true 180000
                $built = $inv.built
                $upstreamReq = $built.httpReq
                $provider = $built.provider

                $upstreamResp = $inv.resp
                $upContentType = if ($upstreamResp.ContentType) { ([string]$upstreamResp.ContentType).ToLowerInvariant() } else { '' }
                $streamReader = New-Object System.IO.StreamReader($upstreamResp.GetResponseStream(), [System.Text.Encoding]::UTF8)

                $res.StatusCode = 200
                $res.ContentType = 'text/event-stream; charset=utf-8'
                $res.SendChunked = $true
                $res.Headers['Cache-Control'] = 'no-cache'
                $res.Headers['Connection'] = 'keep-alive'
                $res.Headers['X-Accel-Buffering'] = 'no'
                $headersSent = $true

                $outStream = $res.OutputStream
                $finalReason = 'stop'
                $lastThinkPing = [DateTime]::MinValue
                $sawSseData = $false
                $plainJsonBuf = New-Object System.Text.StringBuilder

                if ($upContentType.Contains('application/json')) {
                    $rawJson = $streamReader.ReadToEnd()
                    if (-not [string]::IsNullOrWhiteSpace($rawJson)) {
                        $parsedObj = $rawJson | ConvertFrom-Json
                        $upErr = Extract-UpstreamError $parsedObj
                        if ($null -ne $upErr) {
                            throw "Upstream error: $upErr"
                        }
                        $fullText = ''
                        if ($parsedObj.choices -and $parsedObj.choices.Count -gt 0) {
                            $fullText = Strip-ThinkTags (Extract-OpenAiChoiceText $parsedObj.choices[0])
                            if ($parsedObj.choices[0].finish_reason) {
                                $finalReason = Normalize-FinishReason ([string]$parsedObj.choices[0].finish_reason)
                            }
                        } elseif ($parsedObj.candidates -and $parsedObj.candidates.Count -gt 0) {
                            $cand = $parsedObj.candidates[0]
                            if ($cand.content -and $cand.content.parts) {
                                $visibleParts = @($cand.content.parts | Where-Object { -not $_.thought -and $null -ne $_.text })
                                $fullText = ($visibleParts | ForEach-Object { [string]$_.text }) -join ''
                            }
                            if ($cand.finishReason) { $finalReason = Normalize-FinishReason ([string]$cand.finishReason) }
                        } elseif ($parsedObj.content -and $parsedObj.content.Count -gt 0) {
                            $fullText = ($parsedObj.content | ForEach-Object { $_.text }) -join "`n"
                            if ($parsedObj.stop_reason) { $finalReason = Normalize-FinishReason ([string]$parsedObj.stop_reason) }
                        }
                        if ($fullText.Length -gt 0) {
                            $chunkJson = ConvertTo-Json -InputObject @{ delta = $fullText } -Compress
                            $chunkBytes = $Utf8NoBom.GetBytes("data: $chunkJson`n`n")
                            $outStream.Write($chunkBytes, 0, $chunkBytes.Length)
                            $outStream.Flush()
                        }
                    }
                } else {
                    while (-not $streamReader.EndOfStream) {
                        $line = $streamReader.ReadLine()
                        if ([string]::IsNullOrWhiteSpace($line)) { continue }
                        $trimmed = $line.Trim()
                        if (-not $sawSseData -and ($trimmed.StartsWith('{') -or $plainJsonBuf.Length -gt 0) -and (-not $trimmed.StartsWith('data:'))) {
                            [void]$plainJsonBuf.AppendLine($line)
                            continue
                        }
                        if (-not $line.StartsWith('data:')) { continue }
                        $sawSseData = $true
                        $dataStr = $line.Substring(5).Trim()
                        if ($dataStr -eq '[DONE]') { break }

                        $deltaText = ''
                        $localReason = $null
                        $streamErrMsg = $null
                        $isThinkingChunk = $false
                        try {
                            $ev = $dataStr | ConvertFrom-Json
                            $upErr = Extract-UpstreamError $ev
                            if ($null -ne $upErr) {
                                $streamErrMsg = $upErr
                            } elseif ($provider -eq 'anthropic') {
                                if ($ev.type -eq 'content_block_delta' -and $null -ne $ev.delta -and $null -ne $ev.delta.text) {
                                    $deltaText = [string]$ev.delta.text
                                } elseif ($ev.type -eq 'message_delta' -and $null -ne $ev.delta -and $null -ne $ev.delta.stop_reason) {
                                    $localReason = [string]$ev.delta.stop_reason
                                }
                            } elseif ($provider -eq 'gemini') {
                                if ($ev.candidates -and $ev.candidates.Count -gt 0) {
                                    $cand = $ev.candidates[0]
                                    if ($cand.content -and $cand.content.parts) {
                                        $visibleParts = @($cand.content.parts | Where-Object { -not $_.thought -and $null -ne $_.text })
                                        $deltaText = ($visibleParts | ForEach-Object { [string]$_.text }) -join ''
                                        if ($deltaText.Length -eq 0 -and @($cand.content.parts | Where-Object { $_.thought }).Count -gt 0) {
                                            $isThinkingChunk = $true
                                        }
                                    }
                                    if ($cand.finishReason) {
                                        $localReason = [string]$cand.finishReason
                                    }
                                }
                            } else {
                                if ($ev.choices -and $ev.choices.Count -gt 0) {
                                    $choice = $ev.choices[0]
                                    $deltaText = Extract-OpenAiChoiceText $choice
                                    if ($deltaText.Length -eq 0 -and $choice.delta -and ($choice.delta.reasoning_content -or $choice.delta.reasoning)) {
                                        $isThinkingChunk = $true
                                    }
                                    if ($choice.finish_reason) {
                                        $localReason = [string]$choice.finish_reason
                                    }
                                }
                            }
                        } catch {}

                        if ($null -ne $streamErrMsg) {
                            throw "Upstream stream error: $streamErrMsg"
                        }

                        if (-not [string]::IsNullOrWhiteSpace($localReason)) {
                            $finalReason = Normalize-FinishReason $localReason
                        }

                        if ($deltaText.Length -gt 0) {
                            $chunkJson = ConvertTo-Json -InputObject @{ delta = $deltaText } -Compress
                            $chunkBytes = $Utf8NoBom.GetBytes("data: $chunkJson`n`n")
                            try {
                                $outStream.Write($chunkBytes, 0, $chunkBytes.Length)
                                $outStream.Flush()
                            } catch {
                                # Client aborted/disconnected
                                $upstreamReq.Abort()
                                break
                            }
                        } elseif ($isThinkingChunk) {
                            $now = [DateTime]::UtcNow
                            if (($now - $lastThinkPing).TotalMilliseconds -ge 900) {
                                $lastThinkPing = $now
                                $thinkJson = ConvertTo-Json -InputObject @{ thinking = $true } -Compress
                                $thinkBytes = $Utf8NoBom.GetBytes("data: $thinkJson`n`n")
                                try {
                                    $outStream.Write($thinkBytes, 0, $thinkBytes.Length)
                                    $outStream.Flush()
                                } catch {
                                    $upstreamReq.Abort()
                                    break
                                }
                            }
                        }
                    }

                    # Handle relays that returned non-SSE plain JSON body without application/json header
                    if (-not $sawSseData -and $plainJsonBuf.Length -gt 0) {
                        $rawFallback = $plainJsonBuf.ToString().Trim()
                        try {
                            $parsedObj = $rawFallback | ConvertFrom-Json
                            $upErr = Extract-UpstreamError $parsedObj
                            if ($null -ne $upErr) {
                                throw "Upstream error: $upErr"
                            }
                            if ($parsedObj.choices -and $parsedObj.choices.Count -gt 0) {
                                $fullText = Strip-ThinkTags (Extract-OpenAiChoiceText $parsedObj.choices[0])
                                if ($parsedObj.choices[0].finish_reason) {
                                    $finalReason = Normalize-FinishReason ([string]$parsedObj.choices[0].finish_reason)
                                }
                                if ($fullText.Length -gt 0) {
                                    $chunkJson = ConvertTo-Json -InputObject @{ delta = $fullText } -Compress
                                    $chunkBytes = $Utf8NoBom.GetBytes("data: $chunkJson`n`n")
                                    $outStream.Write($chunkBytes, 0, $chunkBytes.Length)
                                    $outStream.Flush()
                                }
                            }
                        } catch {
                            if ($_.Exception.Message -like 'Upstream error:*') { throw }
                        }
                    }
                }

                try {
                    $doneJson = ConvertTo-Json -InputObject @{ done = $true; finishReason = $finalReason; model = $built.model } -Compress
                    $doneBytes = $Utf8NoBom.GetBytes("data: $doneJson`n`n")
                    $outStream.Write($doneBytes, 0, $doneBytes.Length)
                    $outStream.Flush()
                    $outStream.Close()
                } catch {}

                $streamReader.Close()
                $upstreamResp.Close()
            } catch [System.Net.WebException] {
                $info = Extract-WebExceptionInfo $_.Exception
                if (-not $headersSent) {
                    Send-Json $res @{ ok = $false; error = $info.message; upstreamStatus = $info.statusCode } $info.statusCode
                } else {
                    try {
                        $errJson = ConvertTo-Json -InputObject @{ error = $info.message } -Compress
                        $errBytes = $Utf8NoBom.GetBytes("data: $errJson`n`n")
                        $res.OutputStream.Write($errBytes, 0, $errBytes.Length)
                        $res.OutputStream.Close()
                    } catch {}
                }
            } catch {
                if ($null -ne $upstreamReq) { try { $upstreamReq.Abort() } catch {} }
                if (-not $headersSent) {
                    try { Send-Json $res @{ ok = $false; error = $_.Exception.Message } 500 } catch {}
                } else {
                    try {
                        $errJson = ConvertTo-Json -InputObject @{ error = $_.Exception.Message } -Compress
                        $errBytes = $Utf8NoBom.GetBytes("data: $errJson`n`n")
                        $res.OutputStream.Write($errBytes, 0, $errBytes.Length)
                        $res.OutputStream.Close()
                    } catch {}
                }
            }
            return
        }

        # Static file serving
        $rel = if ($path -eq '/') { 'index.html' } else { $path.TrimStart('/') }
        $rel = $rel -replace '/', '\'
        $fullPath = [System.IO.Path]::GetFullPath((Join-Path $PublicDir $rel))
        $pubFull = [System.IO.Path]::GetFullPath($PublicDir)
        $pubFullWithSep = $pubFull.TrimEnd('\') + '\'
        if (-not ($fullPath.Equals($pubFull, [System.StringComparison]::OrdinalIgnoreCase) -or $fullPath.StartsWith($pubFullWithSep, [System.StringComparison]::OrdinalIgnoreCase))) {
            Send-Json $res @{ ok = $false; error = 'Forbidden' } 403
            return
        }
        if (Test-Path -LiteralPath $fullPath -PathType Leaf) {
            $bytes = [System.IO.File]::ReadAllBytes($fullPath)
            Send-Bytes $res $bytes (Get-MimeType $fullPath) 200
        } else {
            Send-Json $res @{ ok = $false; error = 'Not found' } 404
        }
    } catch {
        try {
            Send-Json $res @{ ok = $false; error = $_.Exception.Message } 500
        } catch {}
    }
}

$RunspacePool = [runspacefactory]::CreateRunspacePool(1, 16)
$RunspacePool.Open()

$Listener = New-Object System.Net.HttpListener
$Listener.Prefixes.Add("http://localhost:$Port/")
$Listener.Prefixes.Add("http://127.0.0.1:$Port/")
$Listener.Start()

Write-Host "=========================================================="
Write-Host " Novel Studio Server v3.0 at http://localhost:$Port"
Write-Host " Data folder   : $DataDir"
Write-Host " Concurrency   : RunspacePool (1-16 threads)"
Write-Host " Features      : Atomic write, rev lock, per-chapter save, SSE"
Write-Host " Press Ctrl+C to stop."
Write-Host "=========================================================="

$WorkerTasks = New-Object System.Collections.Generic.List[object]

function Sweep-Workers {
    for ($i = $WorkerTasks.Count - 1; $i -ge 0; $i--) {
        $item = $WorkerTasks[$i]
        if ($item.AsyncResult.IsCompleted) {
            try { $item.PowerShell.EndInvoke($item.AsyncResult) } catch {}
            try { $item.PowerShell.Dispose() } catch {}
            $WorkerTasks.RemoveAt($i)
        }
    }
}

try {
    while ($Listener.IsListening) {
        $ctxTask = $Listener.GetContextAsync()
        while (-not $ctxTask.AsyncWaitHandle.WaitOne(200)) {
            Sweep-Workers
        }
        if ($ctxTask.IsFaulted -or $ctxTask.IsCanceled) { continue }
        $ctx = $ctxTask.Result
        Sweep-Workers

        $ps = [powershell]::Create()
        $ps.RunspacePool = $RunspacePool
        [void]$ps.AddScript($RequestHandler)
        [void]$ps.AddArgument($ctx)
        [void]$ps.AddArgument($PublicDir)
        [void]$ps.AddArgument($DataDir)
        [void]$ps.AddArgument($ProjectsDir)
        [void]$ps.AddArgument($HistoryDir)
        [void]$ps.AddArgument($ExportsDir)
        [void]$ps.AddArgument($BackupsDir)
        [void]$ps.AddArgument($ProjectLocks)

        $ar = $ps.BeginInvoke()
        $WorkerTasks.Add([PSCustomObject]@{ PowerShell = $ps; AsyncResult = $ar })
    }
} finally {
    if ($null -ne $Listener) {
        try { $Listener.Stop() } catch {}
        try { $Listener.Close() } catch {}
    }
    if ($null -ne $RunspacePool) {
        try { $RunspacePool.Close() } catch {}
        try { $RunspacePool.Dispose() } catch {}
    }
}
