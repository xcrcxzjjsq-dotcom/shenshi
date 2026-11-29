$readProbe = Join-Path $env:TEMP 'xiaom-appc-read.txt'
Set-Content -LiteralPath $readProbe -Value 'probe' -Encoding Ascii
$代码 = @'
using System;
using System.Runtime.InteropServices;
public class XiaoMAppContainerPoc {
  [StructLayout(LayoutKind.Sequential)] public struct IO_COUNTERS { public ulong ReadOperationCount, WriteOperationCount, OtherOperationCount, ReadTransferCount, WriteTransferCount, OtherTransferCount; }
  [StructLayout(LayoutKind.Sequential)] public struct JOBOBJECT_BASIC_LIMIT_INFORMATION { public long PerProcessUserTimeLimit, PerJobUserTimeLimit; public uint LimitFlags; public IntPtr MinimumWorkingSetSize, MaximumWorkingSetSize; public uint ActiveProcessLimit; public IntPtr Affinity; public uint PriorityClass, SchedulingClass; }
  [StructLayout(LayoutKind.Sequential)] public struct JOBOBJECT_EXTENDED_LIMIT_INFORMATION { public JOBOBJECT_BASIC_LIMIT_INFORMATION BasicLimitInformation; public IO_COUNTERS IoInfo; public IntPtr ProcessMemoryLimit, JobMemoryLimit, PeakProcessMemoryUsed, PeakJobMemoryUsed; }
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] public struct STARTUPINFO { public uint cb; public string lpReserved, lpDesktop, lpTitle; public uint dwX, dwY, dwXSize, dwYSize, dwXCountChars, dwYCountChars, dwFillAttribute, dwFlags, wShowWindow, cbReserved2; public IntPtr lpReserved2, hStdInput, hStdOutput, hStdError; }
  [StructLayout(LayoutKind.Sequential)] public struct PROCESS_INFORMATION { public IntPtr hProcess, hThread; public uint dwProcessId, dwThreadId; }
  [StructLayout(LayoutKind.Sequential)] public struct SECURITY_CAPABILITIES { public IntPtr AppContainerSid; public IntPtr Capabilities; public uint CapabilityCount; public uint Reserved; }
  [DllImport("kernel32.dll")] public static extern IntPtr CreateJobObject(IntPtr a, string b);
  [DllImport("kernel32.dll")] public static extern bool SetInformationJobObject(IntPtr h, int c, IntPtr i, uint l);
  [DllImport("kernel32.dll")] public static extern bool AssignProcessToJobObject(IntPtr j, IntPtr p);
  [DllImport("kernel32.dll")] public static extern bool CloseHandle(IntPtr h);
  [DllImport("advapi32.dll", SetLastError=true)] public static extern bool OpenProcessToken(IntPtr process, uint access, out IntPtr token);
  [DllImport("kernel32.dll")] public static extern bool ResumeThread(IntPtr h);
  [DllImport("kernel32.dll")] public static extern uint WaitForSingleObject(IntPtr h, uint ms);
  [DllImport("kernel32.dll")] public static extern bool GetExitCodeProcess(IntPtr h, out uint code);
  [DllImport("kernelbase.dll", SetLastError=true)] public static extern bool CreateAppContainerToken(IntPtr baseToken, ref SECURITY_CAPABILITIES caps, out IntPtr token);
  [DllImport("userenv.dll", CharSet=CharSet.Unicode)] public static extern int CreateAppContainerProfile(string name, string display, string desc, IntPtr caps, uint capCount, out IntPtr sid);
  [DllImport("userenv.dll", CharSet=CharSet.Unicode)] public static extern int DeriveAppContainerSidFromAppContainerName(string name, out IntPtr sid);
  [DllImport("userenv.dll", CharSet=CharSet.Unicode)] public static extern int DeleteAppContainerProfile(string name);
  [DllImport("advapi32.dll")] public static extern IntPtr FreeSid(IntPtr sid);
  [DllImport("advapi32.dll", CharSet=CharSet.Unicode)] public static extern bool ConvertSidToStringSid(IntPtr sid, out string str);
  [DllImport("advapi32.dll", CharSet=CharSet.Unicode, SetLastError=true)] public static extern bool CreateProcessAsUser(IntPtr t, string app, string cmd, IntPtr pa, IntPtr ta, bool inherit, uint flags, IntPtr env, string cwd, ref STARTUPINFO si, out PROCESS_INFORMATION pi);

  static IntPtr MakeJob() {
    IntPtr job = CreateJobObject(IntPtr.Zero, null);
    if (job == IntPtr.Zero) throw new Exception("CreateJobObject failed " + Marshal.GetLastWin32Error());
    var info = new JOBOBJECT_EXTENDED_LIMIT_INFORMATION();
    info.BasicLimitInformation.LimitFlags = 0x2000;
    IntPtr ptr = Marshal.AllocHGlobal(Marshal.SizeOf(info));
    Marshal.StructureToPtr(info, ptr, false);
    SetInformationJobObject(job, 9, ptr, (uint)Marshal.SizeOf(info));
    Marshal.FreeHGlobal(ptr);
    return job;
  }

  public static string RunCmd(IntPtr token, string cmd, int waitMs, bool killEarly) {
    IntPtr job = MakeJob();
    var sw = System.Diagnostics.Stopwatch.StartNew();
    var si = new STARTUPINFO(); si.cb = (uint)Marshal.SizeOf(si);
    PROCESS_INFORMATION pi;
    var ok = CreateProcessAsUser(token, null, cmd, IntPtr.Zero, IntPtr.Zero, false, 0x4 | 0x08000000, IntPtr.Zero, null, ref si, out pi);
    if (!ok) return "CREATE_FAILED err=" + Marshal.GetLastWin32Error();
    var assigned = AssignProcessToJobObject(job, pi.hProcess);
    ResumeThread(pi.hThread);
    var spawnMs = sw.ElapsedMilliseconds;
    if (killEarly) {
      WaitForSingleObject(pi.hProcess, 1000);
      CloseHandle(job);
      WaitForSingleObject(pi.hProcess, 1000);
      var alive = WaitForSingleObject(pi.hProcess, 0) == 258;
      CloseHandle(pi.hThread); CloseHandle(pi.hProcess);
      return "pid=" + pi.dwProcessId + " assigned=" + assigned + " spawnMs=" + spawnMs + " aliveAfterJobClose=" + alive;
    }
    WaitForSingleObject(pi.hProcess, (uint)waitMs);
    uint code; GetExitCodeProcess(pi.hProcess, out code);
    CloseHandle(job);
    CloseHandle(pi.hThread); CloseHandle(pi.hProcess);
    return "pid=" + pi.dwProcessId + " assigned=" + assigned + " spawnMs=" + spawnMs + " exit=" + code;
  }

  public static string[] RunAll() {
    var lines = new System.Collections.Generic.List<string>();
    IntPtr sid;
    int hr = CreateAppContainerProfile("XiaoM.AppContainer.POC", "XiaoM POC", "XiaoM AppContainer POC", IntPtr.Zero, 0, out sid);
    if (hr < 0) {
      int hr2 = DeriveAppContainerSidFromAppContainerName("XiaoM.AppContainer.POC", out sid);
      if (hr2 < 0) return new string[] { "PROFILE_CREATE_FAILED hr=0x" + hr.ToString("X8") + " derive=0x" + hr2.ToString("X8") };
      lines.Add("PROFILE_EXISTS");
    } else {
      lines.Add("PROFILE_CREATED");
    }
    string sidStr; ConvertSidToStringSid(sid, out sidStr);
    lines.Add("SID=" + sidStr);
    IntPtr baseToken;
    if (!OpenProcessToken(System.Diagnostics.Process.GetCurrentProcess().Handle, 0x0001 | 0x0002 | 0x0008, out baseToken)) { lines.Add("BASE_TOKEN_FAILED err=" + Marshal.GetLastWin32Error()); return lines.ToArray(); }
    var caps = new SECURITY_CAPABILITIES();
    caps.AppContainerSid = sid;
    caps.Capabilities = IntPtr.Zero;
    caps.CapabilityCount = 0;
    caps.Reserved = 0;
    IntPtr token = IntPtr.Zero;
    bool tokOk = CreateAppContainerToken(baseToken, ref caps, out token);
    if (!tokOk || token == IntPtr.Zero) { lines.Add("TOKEN_FAILED err=" + Marshal.GetLastWin32Error()); CloseHandle(baseToken); return lines.ToArray(); }
    lines.Add("TOKEN_CREATED");
    lines.Add("KILL_TEST " + RunCmd(token, "cmd.exe /c \"powershell.exe -NoProfile -Command Start-Sleep -Seconds 8\"", 1000, true));
    lines.Add("READ_HOSTS " + RunCmd(token, "cmd.exe /c \"type C:\\Windows\\System32\\drivers\\etc\\hosts >nul 2>&1\"", 10000, false));
    lines.Add("READ_USER_FILE " + RunCmd(token, "cmd.exe /c \"type C:\\Users\\Administrator\\AppData\\Local\\Temp\\xiaom-appc-read.txt >nul 2>&1\"", 10000, false));
    lines.Add("WRITE_OUTSIDE " + RunCmd(token, "cmd.exe /c \"echo probe > C:\\Users\\Administrator\\AppData\\Local\\Temp\\xiaom-appc-probe.txt\"", 10000, false));
    lines.Add("NET_CURL " + RunCmd(token, "cmd.exe /c \"C:\\Windows\\System32\\curl.exe -I https://example.com >nul 2>&1\"", 15000, false));
    CloseHandle(token);
    CloseHandle(baseToken);
    DeleteAppContainerProfile("XiaoM.AppContainer.POC");
    FreeSid(sid);
    return lines.ToArray();
  }
}
'@
Add-Type -TypeDefinition $代码 -Language CSharp
[XiaoMAppContainerPoc]::RunAll() | ForEach-Object { Write-Output $_ }
Remove-Item -LiteralPath $readProbe -Force -ErrorAction SilentlyContinue
