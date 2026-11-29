using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;

// 受限令牌 POC：CreateRestrictedToken(DISABLE_MAX_PRIVILEGE) + CreateProcessAsUser
// 验证非 AppContainer 的受限令牌能否执行用户路径 codex.exe（AppContainer 被拒的对照）。
class 受限令牌POC
{
    [StructLayout(LayoutKind.Sequential)]
    struct STARTUPINFO { public int cb; public string lpReserved, lpDesktop, lpTitle; public int dwX, dwY, dwXSize, dwYSize, dwXCountChars, dwYCountChars, dwFillAttribute, dwFlags; public short wShowWindow, cbReserved2; public IntPtr lpReserved2, hStdInput, hStdOutput, hStdError; }
    [StructLayout(LayoutKind.Sequential)]
    struct PROCESS_INFORMATION { public IntPtr hProcess, hThread; public int dwProcessId, dwThreadId; }

    [DllImport("advapi32.dll", SetLastError = true)] static extern bool OpenProcessToken(IntPtr h, int access, out IntPtr token);
    [DllImport("advapi32.dll", SetLastError = true)] static extern bool CreateRestrictedToken(IntPtr existing, uint flags, uint disableSidCount, IntPtr sidsToDisable, uint deletePrivCount, IntPtr privsToDelete, uint restrictSidCount, IntPtr sidsToRestrict, out IntPtr newToken);
    [DllImport("advapi32.dll", SetLastError = true, CharSet = CharSet.Unicode)] static extern bool CreateProcessAsUserW(IntPtr token, string app, string cmd, IntPtr pa, IntPtr ta, bool inherit, uint flags, IntPtr env, string cwd, ref STARTUPINFO si, out PROCESS_INFORMATION pi);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool CloseHandle(IntPtr h);
    [DllImport("kernel32.dll")] static extern uint WaitForSingleObject(IntPtr h, uint ms);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool GetExitCodeProcess(IntPtr h, out uint code);

    static int Main(string[] args)
    {
        string codex = args.Length > 0 ? args[0] : "";
        string cwd = args.Length > 1 ? args[1] : Path.GetTempPath();
        string outFile = Path.Combine(cwd, "restricted-poc-out.txt");
        IntPtr token;
        if (!OpenProcessToken(Process.GetCurrentProcess().Handle, 0x000B, out token)) { Console.WriteLine("OpenProcessToken FAIL " + Marshal.GetLastWin32Error()); return 2; }
        IntPtr restricted;
        // DISABLE_MAX_PRIVILEGE = 0x1：丢弃除 SeChangeNotifyPrivilege 外所有特权
        if (!CreateRestrictedToken(token, 0x1, 0, IntPtr.Zero, 0, IntPtr.Zero, 0, IntPtr.Zero, out restricted)) { Console.WriteLine("CreateRestrictedToken FAIL " + Marshal.GetLastWin32Error()); CloseHandle(token); return 3; }
        var si = new STARTUPINFO(); si.cb = Marshal.SizeOf(typeof(STARTUPINFO));
        string cmd = "cmd.exe /d /s /c \"\"" + codex + "\" --version > \"" + outFile + "\" 2>&1\"";
        PROCESS_INFORMATION pi;
        if (!CreateProcessAsUserW(restricted, null, cmd, IntPtr.Zero, IntPtr.Zero, false, 0x08000000, IntPtr.Zero, cwd, ref si, out pi))
        { Console.WriteLine("CreateProcessAsUser FAIL " + Marshal.GetLastWin32Error()); CloseHandle(restricted); CloseHandle(token); return 4; }
        WaitForSingleObject(pi.hProcess, 30000);
        uint exit; GetExitCodeProcess(pi.hProcess, out exit);
        CloseHandle(pi.hThread); CloseHandle(pi.hProcess); CloseHandle(restricted); CloseHandle(token);
        string outText = File.Exists(outFile) ? File.ReadAllText(outFile, Encoding.UTF8).Trim() : "(无输出文件)";
        Console.WriteLine("EXIT=" + exit);
        Console.WriteLine("OUT=" + outText);
        return (int)exit;
    }
}
