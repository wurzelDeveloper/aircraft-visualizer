# Airspace Visualizer - Quick Start Script
# Usage: .\start.ps1 [--dev] [--build]

param(
    [switch]$dev,
    [switch]$build
)

$ErrorActionPreference = "Stop"
$projectRoot = $PSScriptRoot

# Activate Python venv
$venvActivate = Join-Path $projectRoot "venv\Scripts\Activate.ps1"
if (Test-Path $venvActivate) {
    & $venvActivate
} else {
    Write-Host "ERROR: Python venv not found. Run 'python -m venv venv' first." -ForegroundColor Red
    exit 1
}

# Check frontend dependencies
$nodeModules = Join-Path $projectRoot "frontend\node_modules"
if (-not (Test-Path $nodeModules)) {
    Write-Host "Installing frontend dependencies..." -ForegroundColor Yellow
    Push-Location (Join-Path $projectRoot "frontend")
    npm install
    Pop-Location
}

if ($build) {
    # Build frontend then start backend only
    Write-Host "Building frontend..." -ForegroundColor Cyan
    Push-Location (Join-Path $projectRoot "frontend")
    npm run build
    Pop-Location
    Write-Host "Starting backend on http://localhost:8000" -ForegroundColor Green
    python -m backend.main
}
elseif ($dev) {
    # Dev mode: start Vite dev server + backend in parallel
    Write-Host "Starting in development mode..." -ForegroundColor Cyan
    Write-Host "  Backend:  http://localhost:8000" -ForegroundColor Green
    Write-Host "  Frontend: http://localhost:5173 (use this)" -ForegroundColor Green

    $backendJob = Start-Job -ScriptBlock {
        Set-Location $using:projectRoot
        & (Join-Path $using:projectRoot "venv\Scripts\Activate.ps1")
        python -m backend.main
    }

    Push-Location (Join-Path $projectRoot "frontend")
    try {
        npm run dev
    } finally {
        Stop-Job $backendJob -ErrorAction SilentlyContinue
        Remove-Job $backendJob -ErrorAction SilentlyContinue
        Pop-Location
    }
}
else {
    # Default: build frontend then serve everything from backend
    if (-not (Test-Path (Join-Path $projectRoot "frontend\dist\index.html"))) {
        Write-Host "Building frontend..." -ForegroundColor Yellow
        Push-Location (Join-Path $projectRoot "frontend")
        npm run build
        Pop-Location
    }
    Write-Host "Starting Airspace Visualizer on http://localhost:8000" -ForegroundColor Green
    python -m backend.main
}
