$代码 = @'
using System;
using System.Runtime.InteropServices;
public class XiaoMSandboxPoc {
  [StructLayout(LayoutKind.Sequential)] public struct IO_COUNTERS { public ulong ReadOperationCount, WriteOperationCount, OtherOperationCount, ReadTransferCount, WriteTransferCount, OtherTransferCount; }
  [StructLayout(LayoutKind.Sequential)] public struct JOBOBJECT_BASIC_LIMIT_INFORMATION { public long PerProcessUserTimeLimit, PerJobUserTimeLimit; public uint LimitFlags; public IntPtr MinimumWorkingSetSize, MaximumWorkingSetSize; public uint ActiveProcessLimit; public IntPtr Affinity; public uint PriorityClass, SchedulingClass; }
  [StructLayout(LayoutKind.Sequential)] public struct JOBOBJECT_EXTENDED_LIMIT_INFORMATION { public JOBOBJECT_BASIC_LIMIT_INFORMATION BasicLimitInformation; public IO_COUNTERS IoInfo; public IntPtr ProcessMemoryLimit, JobMemoryLimit, PeakProcessMemoryUsed, PeakJobMemoryUsed; }
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] public struct STARTUPINFO { public uint cb; public string lpReserved, lpDesktop, lpTitle; public uint dwX, dwY, dwXSize, dwYSize, dwXCountChars, dwYCountChars, dwFillAttribute, dwFlags, wShowWindow, cbReserved2; public IntPtr lpReserved2, hStdInput, hStdOutput, hStdError; }
  [StructLayout(LayoutKind.Sequential)] public struct PROCESS_INFORMATION { public IntPtr hProcess, hThread; public uint dwProcessId, dwThreadId; }
  [DllImport("kernel32.dll")] public static extern IntPtr CreateJobObject(IntPtr a, string b);
  [DllImport("kernel32.dll")] public static extern bool SetInformationJobObject(IntPtr h, int c, IntPtr i, uint l);
  [DllImport("kernel32.dll")] public static extern bool AssignProcessToJobObject(IntPtr j, IntPtr p);
  [DllImport("kernel32.dll")] public static extern bool CloseHandle(IntPtr h);
  [DllImport("kernel32.dll")] public static extern bool ResumeThread(IntPtr h);
  [DllImport("kernel32.dll")] public static extern uint WaitForSingleObject(IntPtr h, uint ms);
  [DllImport("advapi32.dll")] public static extern bool OpenProcessToken(IntPtr p, uint a, out IntPtr t);
  [DllImport("advapi32.dll")] public static extern bool CreateRestrictedToken(IntPtr t, uint f, uint ds, IntPtr s, uint dp, IntPtr p, uint rs, IntPtr r, out IntPtr n);
  [DllImport("advapi32.dll", CharSet = CharSet.Unicode)] public static extern bool CreateProcessAsUser(IntPtr t, string app, string cmd, IntPtr pa, IntPtr ta, bool inherit, uint flags, IntPtr env, string cwd, ref STARTUPINFO si, out PROCESS_INFORMATION pi);
  public static string Run(string cmd) {
    IntPtr job = CreateJobObject(IntPtr.Zero, null);
    if (job == IntPtr.Zero) return "CreateJobObject failed " + Marshal.GetLastWin32Error();
    var info = new JOBOBJECT_EXTENDED_LIMIT_INFORMATION();
    info.BasicLimitInformation.LimitFlags = 0x2000;
    IntPtr ptr = Marshal.AllocHGlobal(Marshal.SizeOf(info));
    Marshal.StructureToPtr(info, ptr, false);
    SetInformationJobObject(job, 9, ptr, (uint)Marshal.SizeOf(info));
    Marshal.FreeHGlobal(ptr);
    IntPtr token;
    if (!OpenProcessToken(System.Diagnostics.Process.GetCurrentProcess().Handle, 0x0001 | 0x0002 | 0x0008, out token)) return "OpenProcessToken failed " + Marshal.GetLastWin32Error();
    IntPtr restricted;
    if (!CreateRestrictedToken(token, 0x0001 | 0x0004, 0, IntPtr.Zero, 0, IntPtr.Zero, 0, IntPtr.Zero, out restricted)) return "CreateRestrictedToken failed " + Marshal.GetLastWin32Error();
    var si = new STARTUPINFO(); si.cb = (uint)Marshal.SizeOf(si);
    PROCESS_INFORMATION pi;
    var ok = CreateProcessAsUser(restricted, null, cmd, IntPtr.Zero, IntPtr.Zero, false, 0x4 | 0x08000000, IntPtr.Zero, null, ref si, out pi);
    if (!ok) return "CreateProcessAsUser failed " + Marshal.GetLastWin32Error();
    var assigned = AssignProcessToJobObject(job, pi.hProcess);
    ResumeThread(pi.hThread);
    CloseHandle(job);
    WaitForSingleObject(pi.hProcess, 3000);
    var alive = WaitForSingleObject(pi.hProcess, 0) == 258;    CloseHandle(pi.hThread); CloseHandle(pi.hProcess); CloseHandle(restricted); CloseHandle(token);
    return "Spawned pid=" + pi.dwProcessId + " assigned=" + assigned + " aliveAfterJobClose=" + alive;
  }
}
'@
Add-Type -TypeDefinition $代码 -Language CSharp
$out = [XiaoMSandboxPoc]::Run('cmd.exe /c "powershell.exe -NoProfile -Command Start-Sleep -Seconds 5"')
Write-Output $out
