# Builds the DevHub phone app APK on Windows (debug-signed by default).
#
# `npx tauri android build` links the Rust library into the Android project with a symlink, which Windows
# only allows with Developer Mode on (Settings → System → For developers). With Developer Mode on, plain
# `npx tauri android build --apk --debug` works and this script isn't needed. Without it, this script lets
# Tauri compile the library (its symlink step fails), copies the library in itself and runs Gradle.
#
#   powershell -ExecutionPolicy Bypass -File scripts\android-apk.ps1            # arm64 phones + x86_64 emulator
#   powershell -ExecutionPolicy Bypass -File scripts\android-apk.ps1 -Release   # unsigned release APK
param(
    [string[]]$Targets = @("aarch64", "x86_64"),
    [switch]$Release
)
$ErrorActionPreference = "Stop"
$root = Split-Path $PSScriptRoot -Parent
$abi = @{ aarch64 = "arm64-v8a"; armv7 = "armeabi-v7a"; i686 = "x86"; x86_64 = "x86_64" }
$arch = @{ aarch64 = "arm64"; armv7 = "arm"; i686 = "x86"; x86_64 = "x86_64" }
$triple = @{ aarch64 = "aarch64-linux-android"; armv7 = "armv7-linux-androideabi"; i686 = "i686-linux-android"; x86_64 = "x86_64-linux-android" }

if (-not $env:ANDROID_HOME) { $env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk" }
if (-not $env:NDK_HOME) {
    $ndk = Get-ChildItem "$env:ANDROID_HOME\ndk" -Directory | Sort-Object { [version]$_.Name } | Select-Object -Last 1
    $env:NDK_HOME = $ndk.FullName
}
# Java's NIO needs a short temp path for its loopback pipe (Gradle fails with "Unable to establish loopback connection").
if (-not $env:JAVA_TOOL_OPTIONS) { $env:JAVA_TOOL_OPTIONS = "-Djdk.net.unixdomain.tmpdir=$env:SystemRoot\Temp" }

$profDir = if ($Release) { "release" } else { "debug" }
$profName = if ($Release) { "Release" } else { "Debug" }
$strip = Get-ChildItem "$env:NDK_HOME\toolchains\llvm\prebuilt\*\bin\llvm-strip.exe" | Select-Object -First 1
$jni = "$root\src-tauri\gen\android\app\src\main\jniLibs"

Push-Location $root
try {
    foreach ($t in $Targets) {
        Write-Host "== Rust library for $t"
        $targs = @("tauri", "android", "build", "--apk", "--target", $t)
        if (-not $Release) { $targs += "--debug" }
        $started = Get-Date
        $ErrorActionPreference = "Continue"  # its symlink step may fail; that's fine
        & npx @targs 2>&1 | ForEach-Object { "$_" } | Where-Object { $_ -notmatch "^\s*Compiling" } | Out-Host
        $ErrorActionPreference = "Stop"
        $so = "$root\src-tauri\target\$($triple[$t])\$profDir\libdevhub_lib.so"
        if (-not (Test-Path $so)) { throw "No library built for $t ($so)" }
        # cargo leaves the .so alone when nothing changed; a compile error leaves an old one: tell them apart
        $fresh = (Get-Item $so).LastWriteTime -ge $started
        if (-not $fresh) {
            Push-Location "$root\src-tauri"; $ErrorActionPreference = "Continue"
            $check = & cargo check --lib --target $triple[$t] --message-format short 2>&1 | ForEach-Object { "$_" }
            $ok = $LASTEXITCODE -eq 0; $ErrorActionPreference = "Stop"; Pop-Location
            if (-not $ok) { $check | Select-Object -Last 20 | Out-Host; throw "The Rust library for $t didn't compile" }
        }
        New-Item -ItemType Directory -Force "$jni\$($abi[$t])" | Out-Null
        Remove-Item "$jni\$($abi[$t])\libdevhub_lib.so" -Force -ErrorAction SilentlyContinue
        Copy-Item $so "$jni\$($abi[$t])\libdevhub_lib.so"
        if ($strip) { & $strip.FullName --strip-debug "$jni\$($abi[$t])\libdevhub_lib.so" }
    }

    Write-Host "== Gradle"
    Push-Location "$root\src-tauri\gen\android"
    Remove-Item -Recurse -Force "app\build\outputs\apk" -ErrorAction SilentlyContinue
    $abis = ($Targets | ForEach-Object { $abi[$_] }) -join ","
    $archs = ($Targets | ForEach-Object { $arch[$_] }) -join ","
    $skip = @("-x", "rustBuildUniversal$profName") + ($Targets | ForEach-Object { "-x"; "rustBuild$((Get-Culture).TextInfo.ToTitleCase($arch[$_]))$profName" })
    & .\gradlew.bat "assembleUniversal$profName" "-PabiList=$abis" "-ParchList=$archs" "-PtargetList=$($Targets -join ',')" @skip --console=plain
    if ($LASTEXITCODE) { throw "Gradle failed" }
    Pop-Location
    Get-ChildItem "$root\src-tauri\gen\android\app\build\outputs\apk" -Recurse -Filter *.apk | ForEach-Object { Write-Host "APK: $($_.FullName) ($([math]::Round($_.Length / 1MB)) MB)" }
}
finally {
    Pop-Location
}
