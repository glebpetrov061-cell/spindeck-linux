# VINYL PLAYER - Windows System Media Transport Controls (SMTC) monitor.
# Uses the real WinRT API Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager
# (Windows 10 1809+ / Windows 11, Windows PowerShell 5.1).
#
# stdout: one JSON snapshot per line  {"type":"sessions","current":"<id>","sessions":[...]}
# stdin : one JSON command per line   {"cmd":"toggle|play|pause|next|prev|seek","id":"<AppUserModelId>","value":<seconds>}
# The process exits when stdin is closed (parent app quit).

$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)

Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
$null = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties, Windows.Media.Control, ContentType = WindowsRuntime]
$null = [Windows.Storage.Streams.IRandomAccessStreamWithContentType, Windows.Storage.Streams, ContentType = WindowsRuntime]

$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
})[0]

function Await($op, [Type]$type) {
    $task = $asTaskGeneric.MakeGenericMethod($type).Invoke($null, @($op))
    $null = $task.Wait(5000)
    if ($task.IsCompleted) { return $task.Result }
    return $null
}

$managerType = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]
$propsType = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties]
$streamType = [Windows.Storage.Streams.IRandomAccessStreamWithContentType]

$mgr = Await ($managerType::RequestAsync()) $managerType
if ($mgr -eq $null) { exit 2 }

$thumbState = @{}
$script:thumbCounter = 0

function Get-Thumb($ref) {
    try {
        $stream = Await ($ref.OpenReadAsync()) $streamType
        if ($stream -eq $null -or $stream.Size -le 0) { return $null }
        $net = [System.IO.WindowsRuntimeStreamExtensions]::AsStreamForRead($stream)
        $ms = New-Object System.IO.MemoryStream
        $net.CopyTo($ms)
        $mime = $stream.ContentType
        if (-not $mime) { $mime = 'image/jpeg' }
        $stream.Dispose()
        return ('data:' + $mime + ';base64,' + [Convert]::ToBase64String($ms.ToArray()))
    } catch { return $null }
}

function Emit-Snapshot {
    $out = @()
    $curId = ''
    try { $cur = $mgr.GetCurrentSession(); if ($cur) { $curId = $cur.SourceAppUserModelId } } catch {}
    foreach ($s in $mgr.GetSessions()) {
        try {
            $id = $s.SourceAppUserModelId
            $props = Await ($s.TryGetMediaPropertiesAsync()) $propsType
            if ($props -eq $null) { continue }
            $pb = $s.GetPlaybackInfo()
            $tl = $s.GetTimelineProperties()
            $statusCode = [int]$pb.PlaybackStatus
            $status = 'stopped'
            if ($statusCode -eq 4) { $status = 'playing' } elseif ($statusCode -eq 5) { $status = 'paused' }

            $key = "$id|$($props.Title)|$($props.Artist)|$($props.AlbumTitle)"
            if (-not $thumbState.ContainsKey($id) -or $thumbState[$id].key -ne $key) {
                $thumbState[$id] = @{ key = $key; tries = 0; tid = 0; done = $false }
            }
            $ts = $thumbState[$id]
            $thumb = $null
            if (-not $ts.done -and $ts.tries -lt 5 -and $props.Thumbnail) {
                $ts.tries++
                $b64 = Get-Thumb $props.Thumbnail
                if ($b64) {
                    $script:thumbCounter++
                    $ts.done = $true
                    $ts.tid = $script:thumbCounter
                    $thumb = $b64
                }
            }

            $pos = [double]$tl.Position.TotalSeconds
            $dur = [double]($tl.EndTime.TotalSeconds - $tl.StartTime.TotalSeconds)
            if ($status -eq 'playing') {
                $age = ([DateTimeOffset]::UtcNow - $tl.LastUpdatedTime).TotalSeconds
                if ($age -gt 0 -and $age -lt 3600) { $pos += $age }
            }
            if ($dur -gt 0 -and $pos -gt $dur) { $pos = $dur }
            if ($pos -lt 0) { $pos = 0 }
            $ctl = $pb.Controls

            $out += [ordered]@{
                id      = $id
                title   = [string]$props.Title
                artist  = [string]$props.Artist
                album   = [string]$props.AlbumTitle
                status  = $status
                pos     = [math]::Round($pos, 2)
                dur     = [math]::Round($dur, 2)
                thumbId = $ts.tid
                thumb   = $thumb
                next    = [bool]$ctl.IsNextEnabled
                prev    = [bool]$ctl.IsPreviousEnabled
                seek    = [bool]$ctl.IsPlaybackPositionEnabled
            }
        } catch {}
    }
    $json = ConvertTo-Json -Compress -Depth 5 -InputObject ([ordered]@{ type = 'sessions'; current = $curId; sessions = @($out) })
    [Console]::Out.WriteLine($json)
    [Console]::Out.Flush()
}

function Handle-Command($c) {
    $target = $null
    foreach ($s in $mgr.GetSessions()) { if ($s.SourceAppUserModelId -eq $c.id) { $target = $s } }
    if ($target -eq $null) { return }
    switch ($c.cmd) {
        'toggle' { $null = Await ($target.TryTogglePlayPauseAsync()) ([bool]) }
        'play'   { $null = Await ($target.TryPlayAsync()) ([bool]) }
        'pause'  { $null = Await ($target.TryPauseAsync()) ([bool]) }
        'next'   { $null = Await ($target.TrySkipNextAsync()) ([bool]) }
        'prev'   { $null = Await ($target.TrySkipPreviousAsync()) ([bool]) }
        'seek'   { $null = Await ($target.TryChangePlaybackPositionAsync([long]([double]$c.value * 10000000))) ([bool]) }
    }
}

$stdin = New-Object System.IO.StreamReader([Console]::OpenStandardInput(), (New-Object System.Text.UTF8Encoding($false)))
$readTask = $stdin.ReadLineAsync()
$tick = 10
while ($true) {
    if ($readTask.IsCompleted) {
        $line = $readTask.Result
        if ($line -eq $null) { break }
        try { Handle-Command (ConvertFrom-Json $line) } catch {}
        $readTask = $stdin.ReadLineAsync()
        $tick = 7   # re-poll shortly after a command so the UI reflects the result
    }
    if ($tick -ge 10) {
        $tick = 0
        try { Emit-Snapshot } catch {}
    }
    $tick++
    Start-Sleep -Milliseconds 100
}
