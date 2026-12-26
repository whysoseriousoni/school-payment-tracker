<#
  Deploys School Fee Tracker with Docker on Windows. Needs only git and Docker Desktop.

    deploy.ps1                   first install, or rebuild and restart the checked-out code
    deploy.ps1 -Action update    install the newest origin/master (backup, build, swap, roll back on failure)
    deploy.ps1 -Action watch     serve the Updates page of the app (leave running)
    deploy.ps1 -Action install   start "watch" automatically when you log in to Windows
    deploy.ps1 -Action backup    back up the database now

  The database and its backups are in a normal folder on this computer, by default next to the
  project: ..\school-payment-tracker-data. Choose another with -DataDir (needed once; it is remembered).

  Optional environment variables for the app (SMTP and so on): deploy\app.env (NAME=value lines).
  Works with Windows PowerShell 5.1 and PowerShell 7.
#>
param(
    [ValidateSet('deploy', 'update', 'watch', 'install', 'backup')] [string]$Action = 'deploy',
    [string]$Name = 'school-fee-tracker',
    [int]$Port = 8443,
    [string]$Branch = 'master',
    [string]$DataDir = '',          # folder on this computer that holds database.db and backups\
    [string[]]$RunOptions = @()     # extra `docker run` options
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
$Repo = Split-Path -Parent $PSScriptRoot
$Volume = "$Name-data"
$OnWindows = $env:OS -eq 'Windows_NT'
Set-Location $Repo
$RequestedDataDir = $DataDir
$env:GIT_TERMINAL_PROMPT = '0'                                  # the hidden agent must never wait for a password
if ($Action -eq 'watch') { $env:GCM_INTERACTIVE = 'never' }

# ---------- helpers ----------

# Runs git / docker, returns its output and throws when it fails.
function Invoke-Tool {
    param([string]$Tool, [string[]]$Arguments, [switch]$AllowFailure)
    $previous = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'    # these tools report progress on stderr
    try { $output = & $Tool @Arguments 2>&1; $code = $LASTEXITCODE }
    finally { $ErrorActionPreference = $previous }
    $text = @($output | Where-Object { $_ -isnot [System.Management.Automation.ErrorRecord] } | ForEach-Object { "$_" })
    if ($code -ne 0 -and -not $AllowFailure) {
        $detail = (@($output | ForEach-Object { "$_" }) | Select-Object -Last 5) -join ' | '
        throw "$Tool $($Arguments[0]) failed: $detail"
    }
    if ($AllowFailure) { return @{ Code = $code; Text = $text } }
    return $text
}

function Git-Line { param([string[]]$Arguments) return (@(Invoke-Tool git $Arguments) -join "`n").Trim() }

function Get-Commit {
    param([string]$Revision)
    $sha, $date, $subject = (Git-Line @('log', '-1', '--format=%h%x09%cI%x09%s', $Revision)) -split "`t", 3
    return @{ sha = $sha; date = $date; subject = $subject }
}

function Test-Container {
    param([string]$Container)
    return (Invoke-Tool docker @('container', 'inspect', $Container) -AllowFailure).Code -eq 0
}

function Test-Running {
    $state = Invoke-Tool docker @('inspect', '-f', '{{.State.Running}}', $Name) -AllowFailure
    return $state.Code -eq 0 -and ($state.Text -join '').Trim() -eq 'true'
}

# The data folder: -DataDir, else the one the running container already uses, else next to the project.
function Resolve-DataDir {
    $folder = $RequestedDataDir
    if (-not $folder) {
        $labels = Invoke-Tool docker @('inspect', '-f', '{{json .Config.Labels}}', $Name) -AllowFailure
        if ($labels.Code -eq 0) { $folder = "$((($labels.Text -join '') | ConvertFrom-Json).'spt.datadir')" }
    }
    if (-not $folder) { $folder = Join-Path (Split-Path -Parent $Repo) "$(Split-Path -Leaf $Repo)-data" }
    $folder = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($folder)
    if ($folder.StartsWith('\\')) { throw 'The data folder must be on a local disk: SQLite is not safe on a network share.' }
    return $folder
}

# Fills an empty data folder before the new container starts. Returns $true when it did.
function Initialize-DataDir {
    param([string]$Image)
    $database = Join-Path $DataDir 'database.db'
    New-Item -ItemType Directory -Force -Path $DataDir | Out-Null
    if (Test-Path $database) { return $false }
    if (Test-Container $Name) {
        Invoke-Tool docker @('cp', "${Name}:/data/store/.", $DataDir) | Out-Null
    } elseif ((Invoke-Tool docker @('volume', 'inspect', $Volume) -AllowFailure).Code -eq 0) {
        $seed = "$Name-seed"
        Invoke-Tool docker @('rm', '-f', $seed) -AllowFailure | Out-Null
        Invoke-Tool docker @('run', '--name', $seed, '-v', "${Volume}:/data", $Image, 'mkdir', '-p', '/data/store') | Out-Null
        Invoke-Tool docker @('cp', "${seed}:/data/store/.", $DataDir) | Out-Null
        Invoke-Tool docker @('rm', $seed) | Out-Null
    }
    $original = Join-Path $Repo 'backend/data_store/database.db'
    if (-not (Test-Path $database) -and (Test-Path $original)) { Copy-Item $original $database }
    if (-not (Test-Path $database)) { return $false }
    Write-Host "Database is now in $DataDir"
    return $true
}

function Get-RunArguments {
    $hosts = @([System.Net.Dns]::GetHostName().ToLower())
    try {
        $hosts += [System.Net.Dns]::GetHostAddresses([System.Net.Dns]::GetHostName()) |
            Where-Object { $_.AddressFamily -eq 'InterNetwork' } | ForEach-Object { $_.ToString() }
    } catch { Write-Warning "Could not read this computer's network address." }
    $arguments = @('-v', "${Volume}:/data", '-v', "${DataDir}:/data/store", '-e', "SPT_CERT_HOSTS=$($hosts -join ',')")
    $envFile = Join-Path $PSScriptRoot 'app.env'
    if (Test-Path $envFile) { $arguments += @('--env-file', $envFile) }
    return $arguments + $RunOptions
}

# Runs one container_tools command while the app is stopped.
function Invoke-Offline {
    param([string]$Image, [string[]]$Command)
    return Invoke-Tool docker (@('run', '--rm') + (Get-RunArguments) + @($Image, 'python', 'container_tools.py') + $Command)
}

function Start-App {
    param([string]$Image)
    Invoke-Tool docker (@('run', '-d', '--name', $Name, '--restart', 'unless-stopped', '--label', "spt.datadir=$DataDir", '-p', "${Port}:8443") +
        (Get-RunArguments) + @($Image)) | Out-Null
}

function Wait-Healthy {
    $deadline = (Get-Date).AddSeconds(120)
    while ((Get-Date) -lt $deadline) {
        if (-not (Test-Running)) { Start-Sleep 3; if (-not (Test-Running)) { return $false } }
        if ((Invoke-Tool docker @('exec', $Name, 'python', 'container_tools.py', 'health') -AllowFailure).Code -eq 0) { return $true }
        Start-Sleep 2
    }
    return $false
}

# ---------- status shown on the app's Updates page ----------

$script:LastUpdate = @{}
$script:Answered = ''
$script:Versions = @{ branch = $Branch; behind = 0; commits = @(); problem = $null }

function Publish-Status {
    if (-not (Test-Running)) { return }
    $status = $script:Versions.Clone()
    $status.last_update = $script:LastUpdate
    $status.answered = $script:Answered
    $file = [System.IO.Path]::GetTempFileName()
    try {
        [System.IO.File]::WriteAllText($file, ($status | ConvertTo-Json -Depth 5))
        Invoke-Tool docker @('cp', $file, "${Name}:/tmp/host_status.json") | Out-Null
        Invoke-Tool docker @('exec', $Name, 'python', 'container_tools.py', 'put-status', '/tmp/host_status.json') | Out-Null
    } catch { Write-Warning $_ } finally { Remove-Item $file -ErrorAction SilentlyContinue }
}

function Set-Progress {
    param([string]$Phase, [string]$Message)
    Write-Host "[$Phase] $Message"
    $script:LastUpdate = @{ phase = $Phase; message = $Message; finished_on = (Get-Date).ToString('s') }
    Publish-Status
}

function Get-DeployedCommit {
    $labels = Invoke-Tool docker @('inspect', '-f', '{{json .Config.Labels}}', $Name) -AllowFailure
    if ($labels.Code -eq 0) { return "$((($labels.Text -join '') | ConvertFrom-Json).'spt.commit')" }
    return ''
}

# Compares the running version with GitHub.
function Update-Versions {
    param([switch]$Fetch)
    $result = @{ branch = $Branch; behind = 0; commits = @(); problem = $null }
    try {
        $deployed = Get-DeployedCommit
        if (-not $deployed) { $deployed = Git-Line @('rev-parse', 'HEAD') }
        $result.current = Get-Commit $deployed
        $result.remote = Git-Line @('remote', 'get-url', 'origin')
        if ($Fetch) { Invoke-Tool git @('fetch', '--prune', 'origin', $Branch) | Out-Null }
        $target = "origin/$Branch"
        $result.latest = Get-Commit $target
        $result.behind = [int](Git-Line @('rev-list', '--count', "$deployed..$target"))
        $result.commits = @(Invoke-Tool git @('log', '--format=%h %s', '-20', "$deployed..$target"))
        if ((Git-Line @('branch', '--show-current')) -ne $Branch) { $result.problem = "The installed copy is not on the $Branch branch." }
        elseif (Git-Line @('status', '--porcelain', '--untracked-files=no')) { $result.problem = 'Program files were edited on this computer. Commit or undo those changes first.' }
        elseif ([int](Git-Line @('rev-list', '--count', "$target..HEAD")) -gt 0) { $result.problem = 'This computer has commits that are not on GitHub.' }
    } catch { $result.problem = "$_" }
    $script:Versions = $result
}

# ---------- build, swap, roll back ----------

function Build-Image {
    $commit = Git-Line @('rev-parse', 'HEAD')
    $image = "${Name}:$($commit.Substring(0, 12))"
    Write-Host "Building $image ..."
    Invoke-Tool docker @('build', '-t', $image, '--label', "spt.commit=$commit", '-f', 'Dockerfile', '.') | Out-Null
    return $image
}

# Replaces the running container. The database is backed up while nothing can write to it,
# and both the old container and the database come back if the new version does not start.
function Switch-App {
    param([string]$Image)
    $old = "$Name-previous"
    $backup = ''
    $hadOld = Test-Container $Name
    if ($hadOld) {
        $oldImage = (Invoke-Tool docker @('inspect', '-f', '{{.Config.Image}}', $Name)) -join ''
        Invoke-Tool docker @('stop', '-t', '20', $Name) | Out-Null
    }
    $moved = $false
    $script:DataDir = Resolve-DataDir    # a manual deploy may have chosen another folder since the agent started
    try {
        $moved = Initialize-DataDir $Image
        if ($hadOld) {
            $backup = "$(Invoke-Offline $oldImage @('backup', 'pre_update') | Where-Object { $_ -like '/data/*.db' } | Select-Object -Last 1)".Trim()
            Invoke-Tool docker @('rm', '-f', $old) -AllowFailure | Out-Null
            Invoke-Tool docker @('rename', $Name, $old) | Out-Null
        }
        Start-App $Image
        if (-not (Wait-Healthy)) {
            $log = (Invoke-Tool docker @('logs', '--tail', '40', $Name) -AllowFailure).Text -join "`n"
            Write-Host $log
            throw 'the new version did not start'
        }
    } catch {
        $reason = "$_"
        if ($hadOld) {
            if (Test-Container $old) {
                Invoke-Tool docker @('rm', '-f', $Name) -AllowFailure | Out-Null
                Invoke-Tool docker @('rename', $old, $Name) | Out-Null
                if ($backup -and -not $moved) { Invoke-Offline $oldImage @('restore', $backup) | Out-Null }
            }
            Invoke-Tool docker @('start', $Name) | Out-Null
        }
        # the old version still has its own copy, so do not leave a second one to go stale
        if ($moved -and $hadOld) {
            Move-Item (Join-Path $DataDir 'database.db') (Join-Path $DataDir "database.failed-$(Get-Date -Format yyyyMMddHHmmss).db") -Force
        }
        throw $reason
    }
    if ($hadOld) { Invoke-Tool docker @('rm', '-f', $old) | Out-Null }
}

# First install only: bring in the encryption key copied into the clone.
function Import-Key {
    param([string]$Image)
    $key = Join-Path $Repo 'backend/secrets/identifier.key'
    if ((Test-Container $Name) -or -not (Test-Path $key)) { return }
    if ((Invoke-Tool docker @('volume', 'inspect', $Volume) -AllowFailure).Code -eq 0) { return }
    $seed = "$Name-seed"
    Invoke-Tool docker @('rm', '-f', $seed) -AllowFailure | Out-Null
    Invoke-Tool docker @('run', '--name', $seed, '-v', "${Volume}:/data", $Image, 'mkdir', '-p', '/data/secrets') | Out-Null
    Invoke-Tool docker @('cp', $key, "${seed}:/data/secrets/identifier.key") | Out-Null
    Invoke-Tool docker @('rm', $seed) | Out-Null
    Write-Host 'Imported identifier.key'
}

function Update-App {
    Update-Versions -Fetch
    if ($script:Versions.problem) { Set-Progress 'failed' "Update not started: $($script:Versions.problem)"; return $false }
    if ($script:Versions.behind -eq 0) { Set-Progress 'done' 'The application is already up to date.'; return $false }
    $previous = Git-Line @('rev-parse', 'HEAD')
    try {
        Set-Progress 'running' 'Downloading and building the new version.'
        Invoke-Tool git @('merge', '--ff-only', "origin/$Branch") | Out-Null
        $image = Build-Image          # the old version keeps running while this builds
        Set-Progress 'running' 'Backing up the database and switching versions.'
        Switch-App $image
        Update-Versions
        Set-Progress 'done' 'Update installed.'
        return $true
    } catch {
        $message = "Update failed and was rolled back: $_"
        try { Invoke-Tool git @('reset', '--keep', $previous) | Out-Null } catch { $message += " | $_" }
        Update-Versions
        Set-Progress 'failed' $message
        return $false
    }
}

# Only one deploy at a time.
function Use-Lock {
    param([scriptblock]$Work)
    $mutex = New-Object System.Threading.Mutex($false, "spt-deploy-$Name")
    try { $owned = $mutex.WaitOne(0) } catch [System.Threading.AbandonedMutexException] { $owned = $true }
    if (-not $owned) { throw 'Another deployment is running.' }
    try { & $Work } finally { $mutex.ReleaseMutex(); $mutex.Dispose() }
}

# Docker Desktop takes a while after login, so start it if needed and wait for it.
function Start-Engine {
    if ((Invoke-Tool docker @('info') -AllowFailure).Code -eq 0) { return }
    $desktop = Join-Path "$env:ProgramFiles" 'Docker\Docker\Docker Desktop.exe'
    if ($OnWindows -and (Test-Path $desktop)) { Start-Process $desktop }
    $deadline = (Get-Date).AddMinutes(5)
    while ((Invoke-Tool docker @('info') -AllowFailure).Code -ne 0) {
        if ((Get-Date) -gt $deadline) { throw 'Docker is not running. Start Docker Desktop and try again.' }
        Start-Sleep 5
    }
}

# ---------- actions ----------

if ($Action -eq 'install') {
    $arguments = "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$PSCommandPath`" -Action watch -Name $Name -Port $Port -Branch $Branch"
    $task = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument $arguments -WorkingDirectory $Repo
    $trigger = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"
    $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero)
    Register-ScheduledTask -TaskName "$Name agent" -Action $task -Trigger $trigger -Settings $settings -Force | Out-Null
    Start-ScheduledTask -TaskName "$Name agent"
    Write-Host "Installed. The app and its update agent now start when you log in."
    return
}

try { Start-Engine }
catch { if ($Action -ne 'watch') { throw }; Write-Warning $_ }   # the agent keeps trying

$DataDir = Resolve-DataDir

if ($Action -eq 'deploy') {
    Use-Lock {
        $image = Build-Image
        Import-Key $image
        Switch-App $image
        Update-Versions
        Publish-Status
        $caFile = Join-Path $Repo 'school-ca.crt'
        Invoke-Tool docker @('cp', "${Name}:/data/secrets/tls/ca.crt", $caFile) | Out-Null
        Write-Host "`nRunning at https://localhost:$Port"
        Write-Host "Database and backups: $DataDir"
        Write-Host "Trust the certificate once:  certutil -user -addstore Root `"$caFile`""
    }
} elseif ($Action -eq 'update') {
    Use-Lock { Update-App | Out-Null }
    if ($script:LastUpdate.phase -eq 'failed') { exit 1 }
} elseif ($Action -eq 'backup') {
    Invoke-Tool docker @('exec', $Name, 'python', 'container_tools.py', 'backup', 'manual') | Out-Null
    Write-Host "Backup saved in $(Join-Path $DataDir 'backups')"
} else {
    Write-Host "Update agent running for $Name. Press Ctrl+C to stop."
    if ((Test-Container $Name) -and -not (Test-Running)) { Invoke-Tool docker @('start', $Name) | Out-Null }
    $lastRead = Invoke-Tool docker @('exec', $Name, 'cat', '/data/store/host_status.json') -AllowFailure
    if ($lastRead.Code -eq 0) {
        try {
            $saved = ($lastRead.Text -join "`n" | ConvertFrom-Json).last_update
            if ($saved.phase -in 'done', 'failed') { $script:LastUpdate = @{ phase = $saved.phase; message = $saved.message; finished_on = "$($saved.finished_on)" } }
        } catch { }
    }
    Update-Versions
    while ($true) {
        try {
            if (Test-Running) {
                $request = (Invoke-Tool docker @('exec', $Name, 'python', 'container_tools.py', 'take-request')) -join ''
                if ($request) {
                    $request = $request | ConvertFrom-Json
                    if ($request.action -eq 'update') {
                        Set-Progress 'running' 'Starting the update.'
                        Invoke-Tool docker @('exec', $Name, 'python', 'container_tools.py', 'clear-request') | Out-Null
                        $updated = $false
                        try { Use-Lock { $script:Updated = Update-App } }
                        catch { Set-Progress 'failed' "Update not started: $_" }
                        if ($script:Updated) {
                            # start again so the agent runs the new version of this script
                            $next = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$PSCommandPath`"", '-Action', 'watch',
                                      '-Name', $Name, '-Port', $Port, '-Branch', $Branch)
                            if ($RunOptions.Count -eq 0) {
                                $shell = (Get-Process -Id $PID).Path
                                if ($OnWindows) { Start-Process $shell -ArgumentList $next -WindowStyle Hidden }
                                else { Start-Process $shell -ArgumentList $next }
                                return
                            }
                        }
                    } else {
                        Invoke-Tool docker @('exec', $Name, 'python', 'container_tools.py', 'clear-request') | Out-Null
                        Update-Versions -Fetch
                        $script:Answered = $request.id
                    }
                }
                Publish-Status
            } else {
                Start-Engine
                if (Test-Container $Name) { Invoke-Tool docker @('start', $Name) -AllowFailure | Out-Null }
            }
        } catch { Write-Warning $_ }
        Start-Sleep 5
    }
}
