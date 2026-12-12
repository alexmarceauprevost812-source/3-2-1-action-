# Lance un programme dans un job Windows sans permission d'en sortir, puis detruit tout le job :
# c'est ce qui arrive aux outils MCP quand l'application de l'IA se ferme.
# Usage : dans-un-job.ps1 <programme> <argument> <fichier a attendre>
$ErrorActionPreference = 'Stop'
Add-Type @"
using System; using System.Runtime.InteropServices;
public static class Job {
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr CreateJobObject(IntPtr a, string n);
  [DllImport("kernel32.dll")] public static extern bool AssignProcessToJobObject(IntPtr j, IntPtr p);
  [DllImport("kernel32.dll")] public static extern bool TerminateJobObject(IntPtr j, uint code);
  [DllImport("kernel32.dll")] public static extern IntPtr GetCurrentProcess();
}
"@
$job = [Job]::CreateJobObject([IntPtr]::Zero, $null)
if (-not [Job]::AssignProcessToJobObject($job, [Job]::GetCurrentProcess())) { throw 'job refuse' }
$p = Start-Process -FilePath $args[0] -ArgumentList ('"' + $args[1] + '"') -NoNewWindow -PassThru
$limite = (Get-Date).AddSeconds(40)
while (-not (Test-Path $args[2]) -and -not $p.HasExited -and (Get-Date) -lt $limite) { Start-Sleep -Milliseconds 200 }
[void][Job]::TerminateJobObject($job, 77)
