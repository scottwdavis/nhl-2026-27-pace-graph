param(
    [string]$Season = "20262027",
    [string]$OutDir = "$PSScriptRoot\data",
    [int]$LeaderLimit = 15
)

$ErrorActionPreference = "Stop"

if (-not (Test-Path $OutDir)) {
    New-Item -ItemType Directory -Path $OutDir -Force | Out-Null
}

Write-Host "Fetching NHL standings from api-web.nhle.com..." -ForegroundColor Cyan
$standingsResp = Invoke-RestMethod -Uri "https://api-web.nhle.com/v1/standings/now" -TimeoutSec 15
$standings = $standingsResp.standings

# Curated NHL team primary/secondary colors tuned for crisp contrast on dark & light backgrounds
$teamColors = @{
    "ANA" = @{ dark = "#FC4C02"; light = "#C83B00" }
    "BOS" = @{ dark = "#FFB81C"; light = "#B57D00" }
    "BUF" = @{ dark = "#3B82F6"; light = "#003087" }
    "CAR" = @{ dark = "#E03A3E"; light = "#CE1126" }
    "CBJ" = @{ dark = "#4F86C6"; light = "#002654" }
    "CGY" = @{ dark = "#EF4444"; light = "#C8102E" }
    "CHI" = @{ dark = "#EF4444"; light = "#CF0A2C" }
    "COL" = @{ dark = "#A84A63"; light = "#6F263D" }
    "DAL" = @{ dark = "#22A366"; light = "#006847" }
    "DET" = @{ dark = "#EF4444"; light = "#CE1126" }
    "EDM" = @{ dark = "#FF6A1A"; light = "#C94600" }
    "FLA" = @{ dark = "#E04856"; light = "#B9975B" }
    "LAK" = @{ dark = "#B8BDC4"; light = "#333333" }
    "MIN" = @{ dark = "#2D9B6E"; light = "#154734" }
    "MTL" = @{ dark = "#E13A3E"; light = "#AF1E2D" }
    "NJD" = @{ dark = "#E63946"; light = "#CE1126" }
    "NSH" = @{ dark = "#FFB81C"; light = "#C48A00" }
    "NYI" = @{ dark = "#F47D30"; light = "#00539B" }
    "NYR" = @{ dark = "#3B82F6"; light = "#0038A8" }
    "OTT" = @{ dark = "#E53946"; light = "#C52032" }
    "PHI" = @{ dark = "#F76926"; light = "#D64700" }
    "PIT" = @{ dark = "#FCB514"; light = "#B87D00" }
    "SEA" = @{ dark = "#68A2B9"; light = "#00586E" }
    "SJS" = @{ dark = "#0099A8"; light = "#006D75" }
    "STL" = @{ dark = "#3B82D6"; light = "#002F87" }
    "TBL" = @{ dark = "#3B82F6"; light = "#002868" }
    "TOR" = @{ dark = "#3B82F6"; light = "#00205B" }
    "UTA" = @{ dark = "#6CACE4"; light = "#095797" }
    "VAN" = @{ dark = "#2E8B57"; light = "#00205B" }
    "VGK" = @{ dark = "#D4AF37"; light = "#8A6D1B" }
    "WPG" = @{ dark = "#6096CC"; light = "#041E42" }
    "WSH" = @{ dark = "#E03A3E"; light = "#C8102E" }
}

$teamsList = @()
$allDatesSet = [System.Collections.Generic.HashSet[string]]::new()
$maxGP = 0
$minPace = 0
$maxPace = 0
$asOfDate = $standings[0].date

$i = 0
foreach ($st in $standings) {
    $i++
    $abbrev = $st.teamAbbrev.default
    Write-Host ("[{0,2}/{1}] Fetching schedule for {2}..." -f $i, $standings.Count, $abbrev) -ForegroundColor Gray

    $schedUrl = "https://api-web.nhle.com/v1/club-schedule-season/$abbrev/$Season"
    $sched = Invoke-RestMethod -Uri $schedUrl -TimeoutSec 15

    $completed = $sched.games |
        Where-Object { $_.gameType -eq 2 -and ($_.gameState -eq "FINAL" -or $_.gameState -eq "OFF") } |
        Sort-Object gameDate, startTimeUTC

    $gp = 0; $w = 0; $l = 0; $otl = 0; $pts = 0
    $games = @()

    foreach ($g in $completed) {
        $gp++
        $isHome = ($g.homeTeam.abbrev -eq $abbrev)
        $myScore = if ($isHome) { [int]$g.homeTeam.score } else { [int]$g.awayTeam.score }
        $oppScore = if ($isHome) { [int]$g.awayTeam.score } else { [int]$g.homeTeam.score }
        $opp = if ($isHome) { $g.awayTeam.abbrev } else { $g.homeTeam.abbrev }
        $lastPeriod = $g.gameOutcome.lastPeriodType
        if (-not $lastPeriod) { $lastPeriod = "REG" }

        $resultCode = ""
        $gPts = 0
        if ($myScore -gt $oppScore) {
            $w++; $gPts = 2; $resultCode = if ($lastPeriod -eq "REG") { "W" } elseif ($lastPeriod -eq "OT") { "OTW" } else { "SOW" }
        } elseif ($lastPeriod -eq "OT" -or $lastPeriod -eq "SO") {
            $otl++; $gPts = 1; $resultCode = if ($lastPeriod -eq "OT") { "OTL" } else { "SOL" }
        } else {
            $l++; $gPts = 0; $resultCode = "L"
        }

        $pts += $gPts
        $pace = $pts - $gp
        if ($pace -lt $minPace) { $minPace = $pace }
        if ($pace -gt $maxPace) { $maxPace = $pace }
        if ($gp -gt $maxGP) { $maxGP = $gp }
        [void]$allDatesSet.Add($g.gameDate)

        $games += [ordered]@{
            gp   = $gp
            date = $g.gameDate
            opp  = $opp
            home = $isHome
            gf   = $myScore
            ga   = $oppScore
            res  = $resultCode
            gPts = $gPts
            pts  = $pts
            pace = $pace
            w    = $w
            l    = $l
            otl  = $otl
        }
    }

    $colorSet = if ($teamColors.ContainsKey($abbrev)) { $teamColors[$abbrev] } else { @{ dark = "#60a5fa"; light = "#1d4ed8" } }

    $teamsList += [ordered]@{
        abbrev     = $abbrev
        name       = $st.teamName.default
        commonName = $st.teamCommonName.default
        conference = $st.conferenceName
        division   = $st.divisionName
        logoLight  = "https://assets.nhle.com/logos/nhl/svg/${abbrev}_light.svg"
        logoDark   = "https://assets.nhle.com/logos/nhl/svg/${abbrev}_dark.svg"
        colorDark  = $colorSet.dark
        colorLight = $colorSet.light
        games      = $games
    }
}

$sortedDates = $allDatesSet | Sort-Object

$teamPayload = [ordered]@{
    season      = $Season
    seasonLabel = "$($Season.Substring(0,4))-$($Season.Substring(6,2))"
    asOfDate    = $asOfDate
    maxGP       = $maxGP
    minPace     = $minPace
    maxPace     = $maxPace
    dates       = @($sortedDates)
    teams       = $teamsList
}

$teamJson = $teamPayload | ConvertTo-Json -Depth 6 -Compress
Set-Content -Path (Join-Path $OutDir "nhl-2026-27.json") -Value $teamJson -Encoding UTF8
Set-Content -Path (Join-Path $OutDir "nhl-2026-27.js") -Value "window.NHL_DATA = $teamJson;" -Encoding UTF8
Write-Host "`nSaved $($teamsList.Count) teams (maxGP=$maxGP, pace=[$minPace, $maxPace])." -ForegroundColor Green

# --- Player Leaders & Game Logs ---
Write-Host "`nFetching NHL skater leaders (points, goals, assists, +/-)..." -ForegroundColor Cyan
$leadersUrl = "https://api-web.nhle.com/v1/skater-stats-leaders/$Season/2?categories=points,goals,assists,plusMinus&limit=$LeaderLimit"
$leadersResp = Invoke-RestMethod -Uri $leadersUrl -TimeoutSec 15

$playerMap = [ordered]@{}
foreach ($cat in @("points", "goals", "assists", "plusMinus")) {
    $list = $leadersResp.$cat
    if (-not $list) { continue }
    foreach ($p in $list) {
        $idKey = [string]$p.id
        if (-not $playerMap.Contains($idKey)) {
            $abbrev = $p.teamAbbrev
            $colorSet = if ($teamColors.ContainsKey($abbrev)) { $teamColors[$abbrev] } else { @{ dark = "#60a5fa"; light = "#1d4ed8" } }
            $playerMap[$idKey] = [ordered]@{
                id         = [int]$p.id
                firstName  = $p.firstName.default
                lastName   = $p.lastName.default
                name       = "$($p.firstName.default) $($p.lastName.default)"
                team       = $abbrev
                position   = $p.position
                sweater    = $p.sweaterNumber
                headshot   = $p.headshot
                colorDark  = $colorSet.dark
                colorLight = $colorSet.light
                cats       = @()
            }
        }
        if ($playerMap[$idKey].cats -notcontains $cat) {
            $playerMap[$idKey].cats += $cat
        }
    }
}

$playersList = @()
$pDatesSet = [System.Collections.Generic.HashSet[string]]::new()
$pMaxGP = 0
$pi = 0
$totalPlayers = $playerMap.Count

foreach ($entry in $playerMap.GetEnumerator()) {
    $pi++
    $pInfo = $entry.Value
    Write-Host ("[{0,2}/{1}] Fetching game log for {2} ({3})..." -f $pi, $totalPlayers, $pInfo.name, $pInfo.team) -ForegroundColor Gray

    $glUrl = "https://api-web.nhle.com/v1/player/$($pInfo.id)/game-log/$Season/2"
    $glResp = Invoke-RestMethod -Uri $glUrl -TimeoutSec 15
    $logs = $glResp.gameLog | Sort-Object gameDate, gameId

    $gp = 0; $cumG = 0; $cumA = 0; $cumPts = 0; $cumPM = 0
    $pGames = @()
    foreach ($g in $logs) {
        $gp++
        $gg = [int]$g.goals
        $ga = [int]$g.assists
        $gpts = [int]$g.points
        $gpm = [int]$g.plusMinus
        $cumG += $gg
        $cumA += $ga
        $cumPts += $gpts
        $cumPM += $gpm
        if ($gp -gt $pMaxGP) { $pMaxGP = $gp }
        [void]$pDatesSet.Add($g.gameDate)

        $pGames += [ordered]@{
            gp   = $gp
            date = $g.gameDate
            opp  = $g.opponentAbbrev
            home = ($g.homeRoadFlag -eq "H")
            gG   = $gg
            gA   = $ga
            gPts = $gpts
            gPM  = $gpm
            g    = $cumG
            a    = $cumA
            pts  = $cumPts
            pm   = $cumPM
        }
    }

    $pInfo.games = $pGames
    $playersList += $pInfo
}

$pSortedDates = $pDatesSet | Sort-Object

$playerPayload = [ordered]@{
    season      = $Season
    seasonLabel = "$($Season.Substring(0,4))-$($Season.Substring(6,2))"
    asOfDate    = $asOfDate
    maxGP       = $pMaxGP
    dates       = @($pSortedDates)
    players     = $playersList
}

$playerJson = $playerPayload | ConvertTo-Json -Depth 6 -Compress
Set-Content -Path (Join-Path $OutDir "nhl-players-2026-27.json") -Value $playerJson -Encoding UTF8
Set-Content -Path (Join-Path $OutDir "nhl-players-2026-27.js") -Value "window.NHL_PLAYERS = $playerJson;" -Encoding UTF8
Write-Host "`nDone! Saved $($playersList.Count) players (maxGP=$pMaxGP, dates=$($pSortedDates.Count))." -ForegroundColor Green
