# Compatible with Windows PowerShell 5.1 and PowerShell 7.
param([switch]$SkipInit)

$ErrorActionPreference = 'Stop'
$exitCode = 0
$oldDbUrl = $env:DB_URL
$oldDbUser = $env:DB_USER
$oldDbPassword = $env:DB_PASSWORD

function Require-Tool([string]$Name) {
    $command = Get-Command $Name -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if (-not $command) {
        throw "Missing $Name. Install it and add it to PATH (see README.md)."
    }
    return $command.Source
}

function Invoke-Checked([string]$Program, [string[]]$Arguments, [string]$FailureMessage) {
    & $Program @Arguments
    if ($LASTEXITCODE -ne 0) {
        throw "$FailureMessage (exit $LASTEXITCODE)"
    }
}

Push-Location -LiteralPath $PSScriptRoot
try {
    $java = Require-Tool 'java'
    $javac = Require-Tool 'javac'
    $mvn = Require-Tool 'mvn'
    if (-not $SkipInit) { $mysql = Require-Tool 'mysql' }
    Invoke-Checked $java @('-version') 'Java check failed'
    Invoke-Checked $javac @('-version') 'JDK check failed'
    Invoke-Checked $mvn @('-v') 'Maven check failed'

    if (-not $SkipInit) {
        Invoke-Checked $mysql @('--version') 'MySQL client check failed'
        Write-Host 'Initialize local demo database (127.0.0.1:3306).'
        $initUser = Read-Host 'MySQL initialization user [root]'
        if ([string]::IsNullOrWhiteSpace($initUser)) { $initUser = 'root' }
        if ($initUser -match '["\r\n]') { throw 'Invalid initialization username.' }

        # Feed a UTF-8 batch file directly to mysql rather than a PowerShell
        # text pipeline (Windows PowerShell 5.1 can corrupt Chinese SQL).
        # The temporary file contains SQL only, never a password.
        $tempSql = [IO.Path]::GetTempFileName()
        try {
            $header = "CREATE DATABASE IF NOT EXISTS meeting_room_booking_demo CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;`nUSE meeting_room_booking_demo;`n"
            $schema = [IO.File]::ReadAllText((Join-Path $PSScriptRoot 'database/schema.sql'))
            $migrate = [IO.File]::ReadAllText((Join-Path $PSScriptRoot 'database/migration-v1.5-credit.sql'))
            $demo = [IO.File]::ReadAllText((Join-Path $PSScriptRoot 'database/demo.sql'))
            [IO.File]::WriteAllText($tempSql, ($header + $schema + "`n" + $migrate + "`n" + $demo + "`n"), [Text.UTF8Encoding]::new($false))
            $mysqlArguments = @(
                '--no-defaults', '--protocol=TCP', '--host=127.0.0.1',
                '--port=3306', ('--user="{0}"' -f $initUser),
                '--password', '--default-character-set=utf8mb4', '--batch'
            )
            $process = Start-Process -FilePath $mysql -ArgumentList $mysqlArguments -RedirectStandardInput $tempSql -NoNewWindow -Wait -PassThru
            if ($process.ExitCode -ne 0) {
                throw "Demo database initialization failed (exit $($process.ExitCode)). Check MySQL service, credentials and permissions."
            }
            Write-Host 'Demo database initialized.'
        } finally {
            Remove-Item -LiteralPath $tempSql -Force -ErrorAction SilentlyContinue
        }
    } else {
        Write-Host 'Skipping initialization; the demo database must already exist.'
    }

    Write-Host 'Building the application...'
    Invoke-Checked $mvn @('-f', 'backend/pom.xml', 'clean', 'package') 'Maven build failed'

    Write-Host 'Enter the MySQL account used by the application (local demo only).'
    $appUser = Read-Host 'MySQL application user [root]'
    if ([string]::IsNullOrWhiteSpace($appUser)) { $appUser = 'root' }
    $password = Read-Host 'MySQL application password' -AsSecureString
    $env:DB_URL = 'jdbc:mysql://127.0.0.1:3306/meeting_room_booking_demo?connectionTimeZone=UTC&characterEncoding=UTF-8'
    $env:DB_USER = $appUser
    $env:DB_PASSWORD = [System.Net.NetworkCredential]::new('', $password).Password
    $password.Dispose()
    Write-Host 'Starting http://127.0.0.1:8080/ (Ctrl+C to stop).'
    Invoke-Checked $java @('-jar', 'backend/target/booking-1.5.0.jar', '--server.address=127.0.0.1') 'Application stopped with an error'
} catch {
    Write-Host ("ERROR: " + $_.Exception.Message) -ForegroundColor Red
    $exitCode = 1
} finally {
    $env:DB_URL = $oldDbUrl
    $env:DB_USER = $oldDbUser
    $env:DB_PASSWORD = $oldDbPassword
    Pop-Location
}
exit $exitCode
