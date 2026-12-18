# FRAMVIX Lens — manual Cloudflare Pages production release
# Run from PowerShell after updating the local main branch.
$ErrorActionPreference = 'Stop'

$repoRoot = Split-Path -Parent $PSScriptRoot
Set-Location $repoRoot

$branch = (git branch --show-current).Trim()
if ($LASTEXITCODE -ne 0) { throw 'Could not read the current Git branch.' }
if ($branch -ne 'main') { throw "Switch to main before release (current branch: $branch)." }

$dirty = git status --porcelain
if ($LASTEXITCODE -ne 0) { throw 'Could not inspect Git working-tree status.' }
if ($dirty) { throw 'Working tree is not clean. Commit or stash local changes before deploying; .env.local is ignored and is safe.' }

$nodeMajor = [int](node -p "Number(process.versions.node.split('.')[0])")
if ($LASTEXITCODE -ne 0 -or $nodeMajor -ne 22) {
  throw "Node.js 22 is required. Current major version: $nodeMajor"
}

$dotenvPath = Join-Path $repoRoot '.env.local'
if (-not (Test-Path $dotenvPath)) { throw 'Missing .env.local. Copy .env.example to .env.local and fill the FRAMVIX Lens browser values first.' }
$dotenv = Get-Content $dotenvPath -Raw
$requiredVariables = @(
  'VITE_SUPABASE_URL',
  'VITE_SUPABASE_PUBLISHABLE_KEY',
  'VITE_GOOGLE_CLIENT_ID',
  'VITE_GOOGLE_API_KEY',
  'VITE_GOOGLE_APP_ID'
)
$missing = @()
foreach ($name in $requiredVariables) {
  $fromProcess = [Environment]::GetEnvironmentVariable($name)
$pattern = '(?m)^\s*' + [regex]::Escape($name) + '\s*=\s*\S.*$'
  if ([string]::IsNullOrWhiteSpace($fromProcess) -and $dotenv -notmatch $pattern) {
    $missing += $name
  }
}
if ($missing.Count -gt 0) {
  throw ('Missing browser build values in .env.local: ' + ($missing -join ', '))
}
if ($dotenv -match 'REPLACE_ME|your-google-|your-restricted-google|123456789012') {
  throw 'The .env.local file still contains example placeholders. Replace them with the real Lens project values before deploying.'
}

Write-Host 'Installing FRAMVIX Lens dependencies...'
npm install --no-package-lock --no-audit --no-fund
if ($LASTEXITCODE -ne 0) { throw 'Dependency installation failed.' }

Write-Host 'Running lint...'
npm run lint
if ($LASTEXITCODE -ne 0) { throw 'Lint failed. Nothing was deployed.' }

Write-Host 'Building production frontend...'
npm run build
if ($LASTEXITCODE -ne 0) { throw 'Production build failed. Nothing was deployed.' }

foreach ($requiredFile in @('dist/index.html', 'dist/_redirects', 'dist/_headers')) {
  if (-not (Test-Path (Join-Path $repoRoot $requiredFile))) {
    throw "Build output is missing $requiredFile. Nothing was deployed."
  }
}

$commit = (git rev-parse HEAD).Trim()
Write-Host "Deploying commit $commit to Cloudflare Pages project framvix-lens..."
npx --yes wrangler pages deploy dist --project-name framvix-lens --branch main --commit-hash $commit --commit-message 'FRAMVIX Lens manual production release'
if ($LASTEXITCODE -ne 0) { throw 'Cloudflare Pages deployment failed.' }

Write-Host ''
Write-Host 'Production deployment command completed.'
Write-Host 'Open https://framvix-lens.pages.dev and smoke-test Studio, Client, Guest and Watermark flows.'

  if ([string]::IsNullOrWhiteSpace($fromProcess) -and $dotenv -notmatch $pattern) {
    $missing += $name
  }
}
if ($missing.Count -gt 0) {
  throw ('Missing browser build values in .env.local: ' + ($missing -join ', '))
}
if ($dotenv -match 'REPLACE_ME|your-google-|your-restricted-google|123456789012') {
  throw 'The .env.local file still contains example placeholders. Replace them with the real Lens project values before deploying.'
}

Write-Host 'Installing FRAMVIX Lens dependencies...'
npm install --no-package-lock --no-audit --no-fund
if ($LASTEXITCODE -ne 0) { throw 'Dependency installation failed.' }

Write-Host 'Running lint...'
npm run lint
if ($LASTEXITCODE -ne 0) { throw 'Lint failed. Nothing was deployed.' }

Write-Host 'Building production frontend...'
npm run build
if ($LASTEXITCODE -ne 0) { throw 'Production build failed. Nothing was deployed.' }

foreach ($requiredFile in @('dist/index.html', 'dist/_redirects', 'dist/_headers')) {
  if (-not (Test-Path (Join-Path $repoRoot $requiredFile))) {
    throw "Build output is missing $requiredFile. Nothing was deployed."
  }
}

$commit = (git rev-parse HEAD).Trim()
Write-Host "Deploying commit $commit to Cloudflare Pages project framvix-lens..."
npx --yes wrangler pages deploy dist --project-name framvix-lens --branch main --commit-hash $commit --commit-message 'FRAMVIX Lens manual production release'
if ($LASTEXITCODE -ne 0) { throw 'Cloudflare Pages deployment failed.' }

Write-Host ''
Write-Host 'Production deployment command completed.'
Write-Host 'Open https://framvix-lens.pages.dev and smoke-test Studio, Client, Guest and Watermark flows.'

  if ([string]::IsNullOrWhiteSpace($fromProcess) -and $dotenv -notmatch $pattern) {
    $missing += $name
  }
}
if ($missing.Count -gt 0) {
  throw ('Missing browser build values in .env.local: ' + ($missing -join ', '))
}
if ($dotenv -match 'REPLACE_ME|your-google-|your-restricted-google|123456789012') {
  throw 'The .env.local file still contains example placeholders. Replace them with the real Lens project values before deploying.'
}

Write-Host 'Installing FRAMVIX Lens dependencies...'
npm install --no-package-lock --no-audit --no-fund
if ($LASTEXITCODE -ne 0) { throw 'Dependency installation failed.' }

Write-Host 'Running lint...'
npm run lint
if ($LASTEXITCODE -ne 0) { throw 'Lint failed. Nothing was deployed.' }

Write-Host 'Building production frontend...'
npm run build
if ($LASTEXITCODE -ne 0) { throw 'Production build failed. Nothing was deployed.' }

foreach ($requiredFile in @('dist/index.html', 'dist/_redirects', 'dist/_headers')) {
  if (-not (Test-Path (Join-Path $repoRoot $requiredFile))) {
    throw "Build output is missing $requiredFile. Nothing was deployed."
  }
}

$commit = (git rev-parse HEAD).Trim()
Write-Host "Deploying commit $commit to Cloudflare Pages project framvix-lens..."
npx --yes wrangler pages deploy dist --project-name framvix-lens --branch main --commit-hash $commit --commit-message 'FRAMVIX Lens manual production release'
if ($LASTEXITCODE -ne 0) { throw 'Cloudflare Pages deployment failed.' }

Write-Host ''
Write-Host 'Production deployment command completed.'
Write-Host 'Open https://framvix-lens.pages.dev and smoke-test Studio, Client, Guest and Watermark flows.'

  if ([string]::IsNullOrWhiteSpace($fromProcess) -and $dotenv -notmatch $pattern) {
    $missing += $name
  }
}
if ($missing.Count -gt 0) {
  throw ('Missing browser build values in .env.local: ' + ($missing -join ', '))
}
if ($dotenv -match 'REPLACE_ME|your-google-|your-restricted-google|123456789012') {
  throw 'The .env.local file still contains example placeholders. Replace them with the real Lens project values before deploying.'
}

Write-Host 'Installing FRAMVIX Lens dependencies...'
npm install --no-package-lock --no-audit --no-fund
if ($LASTEXITCODE -ne 0) { throw 'Dependency installation failed.' }

Write-Host 'Running lint...'
npm run lint
if ($LASTEXITCODE -ne 0) { throw 'Lint failed. Nothing was deployed.' }

Write-Host 'Building production frontend...'
npm run build
if ($LASTEXITCODE -ne 0) { throw 'Production build failed. Nothing was deployed.' }

foreach ($requiredFile in @('dist/index.html', 'dist/_redirects', 'dist/_headers')) {
  if (-not (Test-Path (Join-Path $repoRoot $requiredFile))) {
    throw "Build output is missing $requiredFile. Nothing was deployed."
  }
}

$commit = (git rev-parse HEAD).Trim()
Write-Host "Deploying commit $commit to Cloudflare Pages project framvix-lens..."
npx --yes wrangler pages deploy dist --project-name framvix-lens --branch main --commit-hash $commit --commit-message 'FRAMVIX Lens manual production release'
if ($LASTEXITCODE -ne 0) { throw 'Cloudflare Pages deployment failed.' }

Write-Host ''
Write-Host 'Production deployment command completed.'
Write-Host 'Open https://framvix-lens.pages.dev and smoke-test Studio, Client, Guest and Watermark flows.'
