# Airspace Visualizer - Setup Script
# Run this script to set up the project quickly

Write-Host "========================================" -ForegroundColor Cyan
Write-Host "  Airspace Visualizer - Setup Script  " -ForegroundColor Cyan
Write-Host "========================================" -ForegroundColor Cyan
Write-Host ""

# Check Python version
Write-Host "Checking Python version..." -ForegroundColor Yellow
$pythonVersion = python --version 2>&1
if ($pythonVersion -match "Python 3\.1[3-9]") {
    Write-Host "  OK: $pythonVersion" -ForegroundColor Green
} else {
    Write-Host "  WARNING: Python 3.13+ recommended" -ForegroundColor Red
    Write-Host "  Found: $pythonVersion" -ForegroundColor Red
}
Write-Host ""

# Create virtual environment
Write-Host "Creating virtual environment..." -ForegroundColor Yellow
if (Test-Path "venv") {
    Write-Host "  Virtual environment already exists" -ForegroundColor Gray
} else {
    python -m venv venv
    Write-Host "  OK: Virtual environment created" -ForegroundColor Green
}
Write-Host ""

# Activate virtual environment
Write-Host "Activating virtual environment..." -ForegroundColor Yellow
& ".\venv\Scripts\Activate.ps1"
Write-Host "  OK: Virtual environment activated" -ForegroundColor Green
Write-Host ""

# Install dependencies
Write-Host "Installing dependencies..." -ForegroundColor Yellow
pip install -r requirements.txt
Write-Host "  OK: Dependencies installed" -ForegroundColor Green
Write-Host ""

# Create data directories
Write-Host "Creating data directories..." -ForegroundColor Yellow
$dirs = @(
    "data\cache\openaip",
    "data\trajectories",
    "logs"
)
foreach ($dir in $dirs) {
    if (!(Test-Path $dir)) {
        New-Item -ItemType Directory -Path $dir -Force | Out-Null
        Write-Host "  Created: $dir" -ForegroundColor Green
    } else {
        Write-Host "  Exists: $dir" -ForegroundColor Gray
    }
}
Write-Host ""

# Check Cesium token
Write-Host "Checking Cesium Ion token..." -ForegroundColor Yellow
$configContent = Get-Content "config.yaml" -Raw
if ($configContent -match "YOUR_CESIUM_ION_TOKEN_HERE") {
    Write-Host "  WARNING: Cesium token not configured!" -ForegroundColor Red
    Write-Host "  Please get a free token from https://ion.cesium.com/" -ForegroundColor Yellow
    Write-Host "  and update config.yaml" -ForegroundColor Yellow
} else {
    Write-Host "  OK: Cesium token configured" -ForegroundColor Green
}
Write-Host ""

# Ask about downloading data
Write-Host "Download OpenAIP data?" -ForegroundColor Yellow
Write-Host "  This will download airspace data for Germany (de)" -ForegroundColor Gray
$download = Read-Host "  Download now? (y/n)"
if ($download -eq "y" -or $download -eq "Y") {
    Write-Host "  Downloading OpenAIP data..." -ForegroundColor Yellow
    python scripts\download_openaip.py --countries de
    Write-Host "  OK: Data downloaded" -ForegroundColor Green
} else {
    Write-Host "  Skipped. You can download later with:" -ForegroundColor Gray
    Write-Host "    python scripts\download_openaip.py --countries de" -ForegroundColor Gray
}
Write-Host ""

# Ask about sample data
Write-Host "Generate sample trajectory data?" -ForegroundColor Yellow
Write-Host "  This will create 3 sample parquet files for testing" -ForegroundColor Gray
$samples = Read-Host "  Generate now? (y/n)"
if ($samples -eq "y" -or $samples -eq "Y") {
    Write-Host "  Generating sample data..." -ForegroundColor Yellow
    python examples\create_sample_data.py
    Write-Host "  OK: Sample data generated" -ForegroundColor Green
} else {
    Write-Host "  Skipped. You can generate later with:" -ForegroundColor Gray
    Write-Host "    python examples\create_sample_data.py" -ForegroundColor Gray
}
Write-Host ""

Write-Host "========================================" -ForegroundColor Cyan
Write-Host "  Setup Complete!                      " -ForegroundColor Green
Write-Host "========================================" -ForegroundColor Cyan
Write-Host ""
Write-Host "Next steps:" -ForegroundColor Yellow
Write-Host "  1. Get a Cesium Ion token from https://ion.cesium.com/" -ForegroundColor White
Write-Host "     and update config.yaml if you haven't already" -ForegroundColor White
Write-Host ""
Write-Host "  2. Start the server:" -ForegroundColor White
Write-Host "     python -m backend.main" -ForegroundColor Cyan
Write-Host ""
Write-Host "  3. Open in browser:" -ForegroundColor White
Write-Host "     http://localhost:8000" -ForegroundColor Cyan
Write-Host ""
Write-Host "Documentation:" -ForegroundColor Yellow
Write-Host "  - README.md           (Full documentation)" -ForegroundColor White
Write-Host "  - QUICKSTART.md       (Quick start guide)" -ForegroundColor White
Write-Host "  - PROJECT_SUMMARY.md  (Project overview)" -ForegroundColor White
Write-Host ""
Write-Host "Examples:" -ForegroundColor Yellow
Write-Host "  - examples\api_usage_example.py" -ForegroundColor White
Write-Host "  - examples\create_sample_data.py" -ForegroundColor White
Write-Host ""
