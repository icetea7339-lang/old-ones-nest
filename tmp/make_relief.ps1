Add-Type -AssemblyName System.Drawing
$srcPath = (Resolve-Path 'design\map\source\extracted\SR_LR\SR_LR.tif').Path
$src = [System.Drawing.Bitmap]::new($srcPath)
$srcRect = [System.Drawing.Rectangle]::new(0, 0, $src.Width, $src.Height)
$srcData = $src.LockBits($srcRect, [System.Drawing.Imaging.ImageLockMode]::ReadOnly, [System.Drawing.Imaging.PixelFormat]::Format8bppIndexed)
$srcBytes = New-Object byte[] ($srcData.Stride * $src.Height)
[System.Runtime.InteropServices.Marshal]::Copy($srcData.Scan0, $srcBytes, 0, $srcBytes.Length)
$src.UnlockBits($srcData)
$out = [System.Drawing.Bitmap]::new(450, 690, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$outRect = [System.Drawing.Rectangle]::new(0, 0, 450, 690)
$outData = $out.LockBits($outRect, [System.Drawing.Imaging.ImageLockMode]::WriteOnly, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$outBytes = New-Object byte[] ($outData.Stride * $out.Height)
for ($y = 0; $y -lt 690; $y++) { for ($x = 0; $x -lt 450; $x++) {
  if ($x -ge 285 -and $x -le 435 -and $y -ge 598 -and $y -le 672) { $mx = $x - 294 + 170; $my = $y + 171; $lon = 124.55 + $mx / 118.0; $lat = 38.75 - $my / 150.0 }
  elseif ($x -ge 406 -and $x -le 450 -and $y -ge 8 -and $y -le 50) { $lon = 130.78 + ($x - 410) / 250.0; $lat = 37.56 - ($y - 8) / 350.0 }
  else { $lon = 124.55 + ($x + 170) / 118.0; $lat = 38.75 - $y / 150.0 }
  $px = [int][Math]::Floor(($lon + 179.98888888888889) / 0.02222222222222); $py = [int][Math]::Floor((89.98888888888889 - $lat) / 0.02222222222222)
  $px = [Math]::Max(0, [Math]::Min($src.Width - 1, $px)); $py = [Math]::Max(0, [Math]::Min($src.Height - 1, $py))
  $v = $srcBytes[$py * $srcData.Stride + $px]; $i = $y * $outData.Stride + $x * 4
  $outBytes[$i] = $v; $outBytes[$i + 1] = $v; $outBytes[$i + 2] = $v; $outBytes[$i + 3] = 255
} }
[System.Runtime.InteropServices.Marshal]::Copy($outBytes, 0, $outData.Scan0, $outBytes.Length)
$out.UnlockBits($outData)
$out.Save((Join-Path (Get-Location) 'design\map\relief_world.png'), [System.Drawing.Imaging.ImageFormat]::Png)
$out.Dispose(); $src.Dispose()
Get-FileHash -Algorithm SHA256 'design\map\relief_world.png' | Format-List
