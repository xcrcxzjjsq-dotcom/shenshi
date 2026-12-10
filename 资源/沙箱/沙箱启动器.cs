using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Cryptography;
using System.Security.Principal;
using System.Text;
using System.Threading;

public class 沙箱启动器
{
    const uint TOKEN_ASSIGN_PRIMARY = 0x0001;
    const uint TOKEN_DUPLICATE = 0x0002;
    const uint TOKEN_QUERY = 0x0008;
    const uint DISABLE_MAX_PRIVILEGE = 0x0001;
    const uint LUA_TOKEN = 0x0004;
    const uint CREATE_SUSPENDED = 0x00000004;
    const uint CREATE_NO_WINDOW = 0x08000000;
    const uint STARTF_USESTDHANDLES = 0x00000100;
    const uint DUPLICATE_SAME_ACCESS = 0x00000002;
    const uint WAIT_TIMEOUT = 258;
    const int JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE = 0x2000;
    const int JOB_OBJECT_EXTENDED_LIMIT_INFORMATION_CLASS = 9;
    const string 配置名 = "XiaoM.Sandbox";
    const string 互联网能力SID = "S-1-15-3-1";

    [StructLayout(LayoutKind.Sequential)]
    struct IO_COUNTERS
    {
        public ulong ReadOperationCount, WriteOperationCount, OtherOperationCount;
        public ulong ReadTransferCount, WriteTransferCount, OtherTransferCount;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct JOBOBJECT_BASIC_LIMIT_INFORMATION
    {
        public long PerProcessUserTimeLimit, PerJobUserTimeLimit;
        public uint LimitFlags;
        public IntPtr MinimumWorkingSetSize, MaximumWorkingSetSize;
        public uint ActiveProcessLimit;
        public IntPtr Affinity;
        public uint PriorityClass, SchedulingClass;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct JOBOBJECT_EXTENDED_LIMIT_INFORMATION
    {
        public JOBOBJECT_BASIC_LIMIT_INFORMATION BasicLimitInformation;
        public IO_COUNTERS IoInfo;
        public IntPtr ProcessMemoryLimit, JobMemoryLimit, PeakProcessMemoryUsed, PeakJobMemoryUsed;
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct STARTUPINFO
    {
        public uint cb;
        public string lpReserved, lpDesktop, lpTitle;
        public uint dwX, dwY, dwXSize, dwYSize, dwXCountChars, dwYCountChars, dwFillAttribute, dwFlags;
        public ushort wShowWindow, cbReserved2;
        public IntPtr lpReserved2, hStdInput, hStdOutput, hStdError;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct PROCESS_INFORMATION
    {
        public IntPtr hProcess, hThread;
        public uint dwProcessId, dwThreadId;
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct STARTUPINFOEX
    {
        public STARTUPINFO StartupInfo;
        public IntPtr lpAttributeList;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct SECURITY_CAPABILITIES
    {
        public IntPtr AppContainerSid;
        public IntPtr Capabilities;
        public uint CapabilityCount;
        public uint Reserved;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct SID_AND_ATTRIBUTES
    {
        public IntPtr Sid;
        public uint Attributes;
    }

    [DllImport("kernel32.dll")] static extern IntPtr CreateJobObject(IntPtr a, string b);
    [DllImport("kernel32.dll")] static extern bool SetInformationJobObject(IntPtr h, int c, IntPtr i, uint l);
    [DllImport("kernel32.dll")] static extern bool AssignProcessToJobObject(IntPtr j, IntPtr p);
    [DllImport("kernel32.dll")] static extern bool TerminateJobObject(IntPtr j, uint code);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
    [DllImport("kernel32.dll")] static extern bool ResumeThread(IntPtr h);
    [DllImport("kernel32.dll")] static extern uint WaitForSingleObject(IntPtr h, uint ms);
    [DllImport("kernel32.dll")] static extern bool GetExitCodeProcess(IntPtr h, out uint code);
    [DllImport("kernel32.dll")] static extern IntPtr GetStdHandle(int which);
    [DllImport("kernel32.dll")] static extern bool DuplicateHandle(IntPtr src, IntPtr h, IntPtr dst, out IntPtr dup, uint access, bool inherit, uint options);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool InitializeProcThreadAttributeList(IntPtr list, int count, int flags, ref IntPtr size);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool UpdateProcThreadAttribute(IntPtr list, uint flags, IntPtr attribute, IntPtr value, IntPtr size, IntPtr previous, IntPtr returnSize);
    [DllImport("kernel32.dll")] static extern void DeleteProcThreadAttributeList(IntPtr list);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool CreateProcess(string app, string cmd, IntPtr pa, IntPtr ta, bool inherit, uint flags, IntPtr env, string cwd, ref STARTUPINFOEX si, out PROCESS_INFORMATION pi);
    [DllImport("kernelbase.dll", SetLastError = true)] static extern bool CreateAppContainerToken(IntPtr baseToken, ref SECURITY_CAPABILITIES caps, out IntPtr token);

    [DllImport("advapi32.dll", SetLastError = true)] static extern bool OpenProcessToken(IntPtr process, uint access, out IntPtr token);
    [DllImport("advapi32.dll")] static extern bool CreateRestrictedToken(IntPtr token, uint flags, uint disableCount, IntPtr disable, uint deleteCount, IntPtr delete, uint restrictCount, IntPtr restrict, out IntPtr newToken);
    [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool CreateProcessAsUser(IntPtr token, string app, string cmd, IntPtr pa, IntPtr ta, bool inherit, uint flags, IntPtr env, string cwd, ref STARTUPINFO si, out PROCESS_INFORMATION pi);
    [DllImport("advapi32.dll", CharSet = CharSet.Unicode)] static extern bool ConvertStringSidToSid(string str, out IntPtr sid);
    [DllImport("advapi32.dll")] static extern IntPtr FreeSid(IntPtr sid);

    const int SE_FILE_OBJECT = 1;
    const uint DACL_SECURITY_INFORMATION = 0x00000004;
    const uint FILE_GENERIC_READ = 0x120089;
    const uint FILE_GENERIC_EXECUTE = 0x1200A0;
    const uint GRANT_ACCESS = 1;
    const uint REVOKE_ACCESS = 4;

    [StructLayout(LayoutKind.Sequential)]
    struct TRUSTEE
    {
        public IntPtr pMultipleTrustee;
        public int MultipleTrusteeOperation;
        public int TrusteeForm;
        public int TrusteeType;
        public IntPtr ptstrName;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct EXPLICIT_ACCESS
    {
        public uint grfAccessPermissions;
        public uint grfAccessMode;
        public uint grfInheritance;
        public TRUSTEE Trustee;
    }

    [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern uint GetNamedSecurityInfo(string objectName, int objectType, uint securityInfo,
        out IntPtr owner, out IntPtr group, out IntPtr dacl, out IntPtr sacl, out IntPtr descriptor);

    [DllImport("advapi32.dll", SetLastError = true)]
    static extern uint SetNamedSecurityInfo(string objectName, int objectType, uint securityInfo,
        IntPtr owner, IntPtr group, IntPtr dacl, IntPtr sacl);

    [DllImport("advapi32.dll", SetLastError = true)]
    static extern uint SetEntriesInAcl(uint count, ref EXPLICIT_ACCESS access, IntPtr oldAcl, out IntPtr newAcl);

    static bool 改安装目录Acl(string path, IntPtr sid, bool grant, out string 错误)
    {
        // 1.7.36：实测 AppContainer 拒绝按完整路径启动用户目录 exe，但对 PATH 中的同名命令可执行。
        // 整目录递归/逐文件补 ACE 既慢（node 目录 2600+ 文件要 8~26 秒）又不能解决绝对路径限制，
        // 因此运行时目录不再改 ACL；命令沙箱统一用 PATH/相对命令，MCP 走受限令牌。
        错误 = "";
        return true;
    }

    [DllImport("userenv.dll", CharSet = CharSet.Unicode)] static extern int CreateAppContainerProfile(string name, string display, string desc, IntPtr caps, uint capCount, out IntPtr sid);
    [DllImport("userenv.dll", CharSet = CharSet.Unicode)] static extern int DeriveAppContainerSidFromAppContainerName(string name, out IntPtr sid);

    // ---- 跨进程 ACL 引用计数 ----
    // 多个沙箱进程（如 MCP 长驻 + run_command 短命令）会共用同一工作区/运行时目录的 ACE。
    // 谁最后退出谁清理；否则短命令结束会把长驻进程仍需要的授权撤掉（实测 EPERM）。
    // 计数以“存活 PID 列表”落盘，宿主用户临时目录内，不授给 AppContainer。
    static string 引用目录() { return Path.Combine(Path.GetTempPath(), "XiaoM.Sandbox.Acl"); }

    static string 引用文件(string path, string profile)
    {
        string 规范化 = profile + "|" + Path.GetFullPath(path).ToLowerInvariant();
        using (var sha = new SHA1Managed())
        {
            byte[] hash = sha.ComputeHash(Encoding.UTF8.GetBytes(规范化));
            var sb = new StringBuilder();
            foreach (byte b in hash) sb.Append(b.ToString("x2"));
            return Path.Combine(引用目录(), sb.ToString() + ".pids");
        }
    }

    static bool 进程活着(int pid)
    {
        try { using (var p = Process.GetProcessById(pid)) return !p.HasExited; }
        catch { return false; }
    }

    static List<int> 读存活引用(string file)
    {
        var list = new List<int>();
        if (!File.Exists(file)) return list;
        foreach (var line in File.ReadAllLines(file))
        {
            int pid;
            if (int.TryParse(line.Trim(), out pid) && 进程活着(pid) && !list.Contains(pid)) list.Add(pid);
        }
        return list;
    }

    static void 引用注册(string path, string profile)
    {
        using (var m = new Mutex(false, @"Local\XiaoM.Sandbox.Acl.Lock"))
        {
            try { m.WaitOne(10000); } catch (AbandonedMutexException) { }
            try
            {
                Directory.CreateDirectory(引用目录());
                string f = 引用文件(path, profile);
                var list = 读存活引用(f);
                int self = Process.GetCurrentProcess().Id;
                if (!list.Contains(self)) list.Add(self);
                File.WriteAllLines(f, list.ConvertAll(x => x.ToString()).ToArray());
            }
            finally { try { m.ReleaseMutex(); } catch { } }
        }
    }

    /** 注销自己；返回 true 表示已无存活使用者，应移除该目录的 ACE。 */
    static bool 引用释放(string path, string profile)
    {
        using (var m = new Mutex(false, @"Local\XiaoM.Sandbox.Acl.Lock"))
        {
            try { m.WaitOne(10000); } catch (AbandonedMutexException) { }
            try
            {
                string f = 引用文件(path, profile);
                var list = 读存活引用(f);
                list.Remove(Process.GetCurrentProcess().Id);
                if (list.Count == 0)
                {
                    try { File.Delete(f); } catch { }
                    return true;
                }
                File.WriteAllLines(f, list.ConvertAll(x => x.ToString()).ToArray());
                return false;
            }
            finally { try { m.ReleaseMutex(); } catch { } }
        }
    }

    [DllImport("kernel32.dll")] static extern IntPtr LocalFree(IntPtr p);

    [DllImport("advapi32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    static extern bool SetFileSecurity(string 路径, uint 信息, byte[] 描述符);

    static void 错(string 文本)
    {
        Console.Error.WriteLine("❌ " + 文本);
    }

    static void 警(string 文本)
    {
        Console.Error.WriteLine("⚠ " + 文本);
    }

    /// <summary>icacls 单次调用上限。工作区可继承 ACE 传播在几万文件时要 7s 以上，8s 会把正常的授权判成超时。</summary>
    const int ICLAS超时毫秒 = 30000;

    static int 运行Icacls(string 路径, string 参数, out string 输出)
    {
        var si = new ProcessStartInfo("icacls.exe");
        si.UseShellExecute = false;
        si.CreateNoWindow = true;
        si.RedirectStandardOutput = true;
        si.RedirectStandardError = true;
        si.Arguments = "\"" + 路径.Replace("\"", "\\\"") + "\" " + (参数 == null ? "" : 参数.Replace('|', ' '));
        var p = Process.Start(si);
        var 输出任务 = p.StandardOutput.ReadToEndAsync();
        var 错误任务 = p.StandardError.ReadToEndAsync();
        // icacls 在个别目录（如 C:\Users）会长时间无响应，必须限时，避免整个命令被吊死。
        if (!p.WaitForExit(ICLAS超时毫秒))
        {
            try { p.Kill(); } catch { }
            输出 = "icacls 超时（" + (ICLAS超时毫秒 / 1000) + "s）";
            return 124;
        }
        输出 = (输出任务.Result + 错误任务.Result).Trim();
        return p.ExitCode;
    }

    static void 移除授权(string 路径, string sidText, bool 递归)
    {
        string 输出;
        int 退出码 = 运行Icacls(路径, "/remove:g|*" + sidText + (递归 ? "|/T" : "") + "|/Q", out 输出);
        if (退出码 != 0) 错("清理沙箱 ACL 失败（icacls 退出码 " + 退出码 + "）：" + 输出);
    }

    /// <summary>读根目录 DACL 判断沙箱 SID 是否已有 ACE；单目录读取是毫秒级。</summary>
    static bool 工作区已授权(string 路径, string sidText)
    {
        // 先读 DACL：icacls /Q 在深目录会枚举到子项，慢机器上自己就会超过限时，
        // 让「授权成功」被误判成「授权失败」。读 ACL 只碰根目录一项。
        try
        {
            var acl = Directory.GetAccessControl(路径);
            foreach (FileSystemAccessRule 规则 in acl.GetAccessRules(true, true, typeof(SecurityIdentifier)))
            {
                if (规则.AccessControlType != AccessControlType.Allow) continue;
                var sid = 规则.IdentityReference as SecurityIdentifier;
                if (sid == null || !string.Equals(sid.Value, sidText, StringComparison.OrdinalIgnoreCase)) continue;
                if ((规则.FileSystemRights & FileSystemRights.Modify) == FileSystemRights.Modify) return true;
            }
            return false;
        }
        catch
        {
            // 读不到 DACL（极少数无读权限目录）时退回 icacls 判定
        }
        string 输出;
        int 退出码 = 运行Icacls(路径, "/Q", out 输出);
        return 退出码 == 0 && 输出.IndexOf(sidText, StringComparison.OrdinalIgnoreCase) >= 0;
    }

    /// <summary>当前宿主用户是否能枚举工作区；用于发现 ACL 被沙箱 ACE 覆盖后锁死宿主的情况。</summary>
    static bool 当前用户可访问(string 路径)
    {
        try
        {
            using (var 项 = Directory.EnumerateFileSystemEntries(路径).GetEnumerator()) { 项.MoveNext(); }
            return true;
        }
        catch
        {
            return false;
        }
    }

    /// <summary>
    /// 工作区授权前必须保证宿主用户仍能读写自己的目录。
    /// 旧版本只检查沙箱 SID，目录被单独写成沙箱 ACE 时会把宿主锁在外面，
    /// 后续 CreateProcess 因当前目录不可遍历返回 267。这里只补回当前用户 ACE，
    /// 不删除任何已有 ACE，也不递归改子项。
    /// </summary>
    static bool 确保宿主可访问(string 路径, out string 错误)
    {
        错误 = "";
        if (!Directory.Exists(路径))
        {
            错误 = "工作目录不存在或不可访问";
            return false;
        }
        if (当前用户可访问(路径)) return true;
        string 宿主Sid = WindowsIdentity.GetCurrent().User.Value;
        string 输出;
        int 码 = 运行Icacls(路径, "/grant|*" + 宿主Sid + ":(OI)(CI)M|/Q|/C", out 输出);
        if (!当前用户可访问(路径))
        {
            错误 = "工作目录对当前用户不可访问（icacls 退出码 " + 码 + "）：" + 输出;
            return false;
        }
        警("工作目录原有 ACL 缺少当前用户权限，已补回：" + 路径);
        return true;
    }

    /// <summary>检查祖先目录是否已有本沙箱的非继承 RX ACE。</summary>
    static bool 祖先已授权(string 路径, SecurityIdentifier sid)
    {
        try
        {
            var acl = Directory.GetAccessControl(路径);
            foreach (FileSystemAccessRule 规则 in acl.GetAccessRules(true, false, typeof(SecurityIdentifier)))
            {
                if (规则.AccessControlType != AccessControlType.Allow) continue;
                if (!sid.Equals(规则.IdentityReference)) continue;
                if ((规则.FileSystemRights & FileSystemRights.ReadAndExecute) == FileSystemRights.ReadAndExecute) return true;
            }
        }
        catch
        {
            // 读不到 ACL 时交给授权阶段统一报错
        }
        return false;
    }

    /// <summary>
    /// 给祖先目录写非继承 RX ACE。必须走 SetFileSecurity 而不是 Set-Acl/icacls：
    /// 后两者设置 DACL 时会让 Windows 对整个子树重刷继承，几万文件要 7~15 秒；
    /// SetFileSecurity 只改目标目录本身，实测毫秒级且不向子项传播。
    /// </summary>
    static bool 授权祖先(string 路径, SecurityIdentifier sid, out string 错误)
    {
        try
        {
            var 安全 = new FileSecurity(路径, AccessControlSections.Access);
            安全.AddAccessRule(new FileSystemAccessRule(
                sid,
                FileSystemRights.ReadAndExecute,
                InheritanceFlags.None,
                PropagationFlags.None,
                AccessControlType.Allow));
            if (!SetFileSecurity(路径, DACL_SECURITY_INFORMATION, 安全.GetSecurityDescriptorBinaryForm()))
            {
                错误 = "SetFileSecurity 失败，Win32 错误 " + Marshal.GetLastWin32Error();
                return false;
            }
            错误 = "";
            return true;
        }
        catch (Exception e)
        {
            错误 = e.Message;
            return false;
        }
    }

    static void 撤销祖先(string 路径, SecurityIdentifier sid)
    {
        try
        {
            var 安全 = new FileSecurity(路径, AccessControlSections.Access);
            安全.RemoveAccessRule(new FileSystemAccessRule(
                sid,
                FileSystemRights.ReadAndExecute,
                InheritanceFlags.None,
                PropagationFlags.None,
                AccessControlType.Allow));
            if (!SetFileSecurity(路径, DACL_SECURITY_INFORMATION, 安全.GetSecurityDescriptorBinaryForm()))
                警("清理上级目录授权失败：" + 路径 + " Win32 " + Marshal.GetLastWin32Error());
        }
        catch (Exception e)
        {
            警("清理上级目录授权失败：" + 路径 + " " + e.Message);
        }
    }

    static IntPtr 取配置Sid(string 名)
    {
        IntPtr sid = IntPtr.Zero;
        // 已存在时直接派生；CreateAppContainerProfile 在部分机器上重复调用很慢。
        int hr = DeriveAppContainerSidFromAppContainerName(名, out sid);
        if (hr >= 0) return sid;
        hr = CreateAppContainerProfile(名, "神识沙箱", "神识命令沙箱", IntPtr.Zero, 0, out sid);
        if (hr >= 0) return sid;
        int hr2 = DeriveAppContainerSidFromAppContainerName(名, out sid);
        if (hr2 >= 0) return sid;
        throw new Exception("创建/读取 AppContainer 配置失败：0x" + hr.ToString("X8") + " / 0x" + hr2.ToString("X8"));
    }

    static string Sid文本(IntPtr sid)
    {
        IntPtr p = IntPtr.Zero;
        // 用 ConvertStringSidToSid 的反向接口不存在；用 icacls 的 *SID 需要字符串，
        // 这里通过 GetSidIdentifierAuthority 不可行，改用 .NET SecurityIdentifier 转换。
        var s = new System.Security.Principal.SecurityIdentifier(sid);
        return s.Value;
    }

    static IntPtr 建令牌(IntPtr sid, bool 允许互联网)
    {
        IntPtr baseToken;
        if (!OpenProcessToken(Process.GetCurrentProcess().Handle, TOKEN_ASSIGN_PRIMARY | TOKEN_DUPLICATE | TOKEN_QUERY, out baseToken))
            throw new Exception("OpenProcessToken 失败：" + Marshal.GetLastWin32Error());

        IntPtr restricted = baseToken;
        IntPtr capSid = IntPtr.Zero;
        IntPtr capArray = IntPtr.Zero;
        try
        {
            var caps = new SECURITY_CAPABILITIES();
            caps.AppContainerSid = sid;
            caps.Capabilities = IntPtr.Zero;
            caps.CapabilityCount = 0;
            caps.Reserved = 0;

            if (允许互联网)
            {
                if (!ConvertStringSidToSid(互联网能力SID, out capSid))
                    throw new Exception("解析 internetClient SID 失败：" + Marshal.GetLastWin32Error());
                capArray = Marshal.AllocHGlobal(Marshal.SizeOf(typeof(SID_AND_ATTRIBUTES)));
                var sa = new SID_AND_ATTRIBUTES();
                sa.Sid = capSid;
                sa.Attributes = 0x00000004; // SE_GROUP_ENABLED
                Marshal.StructureToPtr(sa, capArray, false);
                caps.Capabilities = capArray;
                caps.CapabilityCount = 1;
            }

            IntPtr token;
            if (!CreateAppContainerToken(restricted, ref caps, out token))
                throw new Exception("CreateAppContainerToken 失败：" + Marshal.GetLastWin32Error());
            return token;
        }
        finally
        {
            if (capArray != IntPtr.Zero) Marshal.FreeHGlobal(capArray);
            if (capSid != IntPtr.Zero) LocalFree(capSid);
            CloseHandle(baseToken);
        }
    }

    static int 执行(IntPtr sid, string 配置名实际, bool 允许互联网, bool 标准输入, bool lpac, string 命令, string 工作目录, uint 超时毫秒, out bool 超时)
    {
        超时 = false;
        IntPtr job = CreateJobObject(IntPtr.Zero, null);
        if (job == IntPtr.Zero) throw new Exception("CreateJobObject 失败：" + Marshal.GetLastWin32Error());
        var info = new JOBOBJECT_EXTENDED_LIMIT_INFORMATION();
        info.BasicLimitInformation.LimitFlags = (uint)JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        IntPtr ptr = Marshal.AllocHGlobal(Marshal.SizeOf(info));
        Marshal.StructureToPtr(info, ptr, false);
        SetInformationJobObject(job, JOB_OBJECT_EXTENDED_LIMIT_INFORMATION_CLASS, ptr, (uint)Marshal.SizeOf(info));
        Marshal.FreeHGlobal(ptr);

        IntPtr dupIn = IntPtr.Zero, dupOut = IntPtr.Zero, dupErr = IntPtr.Zero;
        IntPtr capSid = IntPtr.Zero, capArray = IntPtr.Zero, capsPtr = IntPtr.Zero, list = IntPtr.Zero, lpacPolicyPtr = IntPtr.Zero;
        IntPtr handleListPtr = IntPtr.Zero;
        int handleCount = 0;
        try
        {
            var si = new STARTUPINFOEX();
            si.StartupInfo.cb = (uint)Marshal.SizeOf(typeof(STARTUPINFOEX));
            si.StartupInfo.dwFlags = STARTF_USESTDHANDLES;
            if (标准输入)
            {
                var inH = GetStdHandle(-10);
                if (inH == IntPtr.Zero || inH == new IntPtr(-1))
                    throw new Exception("stdio 模式缺少 stdin 句柄");
                if (!DuplicateHandle(Process.GetCurrentProcess().Handle, inH, Process.GetCurrentProcess().Handle, out dupIn, 0, true, DUPLICATE_SAME_ACCESS))
                    throw new Exception("复制 stdin 句柄失败：" + Marshal.GetLastWin32Error());
                si.StartupInfo.hStdInput = dupIn;
            }
            var outH = GetStdHandle(-11);
            var errH = GetStdHandle(-12);
            if (outH != IntPtr.Zero && outH != new IntPtr(-1))
            {
                if (!DuplicateHandle(Process.GetCurrentProcess().Handle, outH, Process.GetCurrentProcess().Handle, out dupOut, 0, true, DUPLICATE_SAME_ACCESS))
                    throw new Exception("复制 stdout 句柄失败：" + Marshal.GetLastWin32Error());
                si.StartupInfo.hStdOutput = dupOut;
            }
            if (errH != IntPtr.Zero && errH != new IntPtr(-1))
            {
                if (!DuplicateHandle(Process.GetCurrentProcess().Handle, errH, Process.GetCurrentProcess().Handle, out dupErr, 0, true, DUPLICATE_SAME_ACCESS))
                    throw new Exception("复制 stderr 句柄失败：" + Marshal.GetLastWin32Error());
                si.StartupInfo.hStdError = dupErr;
            }

            var caps = new SECURITY_CAPABILITIES();
            caps.AppContainerSid = sid;
            caps.Capabilities = IntPtr.Zero;
            caps.CapabilityCount = 0;
            caps.Reserved = 0;
            if (允许互联网)
            {
                if (!ConvertStringSidToSid(互联网能力SID, out capSid))
                    throw new Exception("解析 internetClient SID 失败：" + Marshal.GetLastWin32Error());
                capArray = Marshal.AllocHGlobal(Marshal.SizeOf(typeof(SID_AND_ATTRIBUTES)));
                var sa = new SID_AND_ATTRIBUTES();
                sa.Sid = capSid;
                sa.Attributes = 0x00000004;
                Marshal.StructureToPtr(sa, capArray, false);
                caps.Capabilities = capArray;
                caps.CapabilityCount = 1;
            }
            capsPtr = Marshal.AllocHGlobal(Marshal.SizeOf(typeof(SECURITY_CAPABILITIES)));
            Marshal.StructureToPtr(caps, capsPtr, false);

            IntPtr size = IntPtr.Zero;
            int attributeCount = lpac ? 2 : 1;
            if (标准输入) attributeCount++;
            InitializeProcThreadAttributeList(IntPtr.Zero, attributeCount, 0, ref size);
            list = Marshal.AllocHGlobal((int)size);
            if (!InitializeProcThreadAttributeList(list, attributeCount, 0, ref size))
                throw new Exception("InitializeProcThreadAttributeList 失败：" + Marshal.GetLastWin32Error());
            if (!UpdateProcThreadAttribute(list, 0, new IntPtr(0x00020009), capsPtr, new IntPtr(Marshal.SizeOf(typeof(SECURITY_CAPABILITIES))), IntPtr.Zero, IntPtr.Zero))
                throw new Exception("UpdateProcThreadAttribute 失败：" + Marshal.GetLastWin32Error());
            if (标准输入)
            {
                // AppContainer 只继承显式列出的句柄；不传 HANDLE_LIST 时 stdio 子进程
                // 会拿不到 stdin/stdout/stderr，表现为 MCP 已启动但没有任何 JSON-RPC 回包。
                var 句柄 = new System.Collections.Generic.List<IntPtr>();
                if (dupIn != IntPtr.Zero) 句柄.Add(dupIn);
                if (dupOut != IntPtr.Zero) 句柄.Add(dupOut);
                if (dupErr != IntPtr.Zero) 句柄.Add(dupErr);
                handleCount = 句柄.Count;
                handleListPtr = Marshal.AllocHGlobal(IntPtr.Size * handleCount);
                for (int i = 0; i < handleCount; i++) Marshal.WriteIntPtr(handleListPtr, i * IntPtr.Size, 句柄[i]);
                if (!UpdateProcThreadAttribute(list, 0, new IntPtr(0x00020002), handleListPtr, new IntPtr(IntPtr.Size * handleCount), IntPtr.Zero, IntPtr.Zero))
                    throw new Exception("stdio 句柄列表设置失败：" + Marshal.GetLastWin32Error());
            }
            if (lpac)
            {
                // PROC_THREAD_ATTRIBUTE_ALL_APPLICATION_PACKAGES_POLICY = 0x0002000F
                // PROCESS_CREATION_ALL_APPLICATION_PACKAGES_OPT_OUT = 0x1
                lpacPolicyPtr = Marshal.AllocHGlobal(4);
                Marshal.WriteInt32(lpacPolicyPtr, 1);
                if (!UpdateProcThreadAttribute(list, 0, new IntPtr(0x0002000F), lpacPolicyPtr, new IntPtr(4), IntPtr.Zero, IntPtr.Zero))
                    throw new Exception("LPAC 属性设置失败：" + Marshal.GetLastWin32Error());
            }
            si.lpAttributeList = list;

            PROCESS_INFORMATION pi;
            string 命令行 = "cmd.exe /d /s /c " + 命令;
            if (!CreateProcess(null, 命令行, IntPtr.Zero, IntPtr.Zero, true, CREATE_SUSPENDED | CREATE_NO_WINDOW | 0x00080000, IntPtr.Zero, 工作目录, ref si, out pi))
            {
                int 创建错误 = Marshal.GetLastWin32Error();
                // 错误 2：配置只派生过 SID 但从未注册（如新引擎配置）。注册后重试一次。
                if (创建错误 == 2)
                {
                    IntPtr 新sid;
                    int hr = CreateAppContainerProfile(配置名实际, "神识引擎沙箱", "神识外部引擎沙箱", IntPtr.Zero, 0, out 新sid);
                    if (hr >= 0) { FreeSid(新sid); }
                    if (!CreateProcess(null, 命令行, IntPtr.Zero, IntPtr.Zero, true, CREATE_SUSPENDED | CREATE_NO_WINDOW | 0x00080000, IntPtr.Zero, 工作目录, ref si, out pi))
                        throw new Exception("CreateProcess(AppContainer) 失败：" + Marshal.GetLastWin32Error());
                }
                else throw new Exception("CreateProcess(AppContainer) 失败：" + 创建错误);
            }

            if (!AssignProcessToJobObject(job, pi.hProcess))
            {
                TerminateJobObject(job, 1);
                throw new Exception("AssignProcessToJobObject 失败：" + Marshal.GetLastWin32Error());
            }
            ResumeThread(pi.hThread);

            uint 有效超时 = 超时毫秒 == 0 ? 0xFFFFFFFFu : 超时毫秒;
            uint wait = WaitForSingleObject(pi.hProcess, 有效超时);
            if (wait == WAIT_TIMEOUT)
            {
                超时 = true;
                TerminateJobObject(job, 124);
                WaitForSingleObject(pi.hProcess, 5000);
            }

            uint code;
            GetExitCodeProcess(pi.hProcess, out code);
            CloseHandle(pi.hThread);
            CloseHandle(pi.hProcess);
            return unchecked((int)code);
        }
        finally
        {
            if (list != IntPtr.Zero) { DeleteProcThreadAttributeList(list); Marshal.FreeHGlobal(list); }
            if (handleListPtr != IntPtr.Zero) Marshal.FreeHGlobal(handleListPtr);
            if (lpacPolicyPtr != IntPtr.Zero) Marshal.FreeHGlobal(lpacPolicyPtr);
            if (capsPtr != IntPtr.Zero) Marshal.FreeHGlobal(capsPtr);
            if (capArray != IntPtr.Zero) Marshal.FreeHGlobal(capArray);
            if (capSid != IntPtr.Zero) LocalFree(capSid);
            if (dupIn != IntPtr.Zero) CloseHandle(dupIn);
            if (dupOut != IntPtr.Zero) CloseHandle(dupOut);
            if (dupErr != IntPtr.Zero) CloseHandle(dupErr);
            CloseHandle(job);
        }
    }

    /**
     * 受限令牌执行（引擎专用，--restricted）：CreateRestrictedToken(DISABLE_MAX_PRIVILEGE)
     * 丢弃危险特权 + CreateProcessAsUser 起进程，整棵进程树进 Job（KILL_ON_JOB_CLOSE）。
     * 不用 AppContainer：实测 AppContainer 拒绝执行用户路径 exe（codex/rg），受限令牌可正常执行。
     * 不改任何目录 ACL（无持久系统授权），文件越界由上层工具边界 + 引擎审批策略兜底。
     * 命令沙箱的 AppContainer 路径（执行）完全不受影响。
     */
    static int 执行受限(string 命令, string 工作目录, uint 超时毫秒, bool 标准输入, out bool 超时)
    {
        超时 = false;
        IntPtr job = CreateJobObject(IntPtr.Zero, null);
        if (job == IntPtr.Zero) throw new Exception("CreateJobObject 失败：" + Marshal.GetLastWin32Error());
        var info = new JOBOBJECT_EXTENDED_LIMIT_INFORMATION();
        info.BasicLimitInformation.LimitFlags = (uint)JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        IntPtr ptr = Marshal.AllocHGlobal(Marshal.SizeOf(info));
        Marshal.StructureToPtr(info, ptr, false);
        SetInformationJobObject(job, JOB_OBJECT_EXTENDED_LIMIT_INFORMATION_CLASS, ptr, (uint)Marshal.SizeOf(info));
        Marshal.FreeHGlobal(ptr);

        IntPtr dupIn = IntPtr.Zero, dupOut = IntPtr.Zero, dupErr = IntPtr.Zero;
        IntPtr baseToken = IntPtr.Zero, restricted = IntPtr.Zero;
        try
        {
            var si = new STARTUPINFO();
            si.cb = (uint)Marshal.SizeOf(typeof(STARTUPINFO));
            si.dwFlags = STARTF_USESTDHANDLES;
            if (标准输入)
            {
                var inH = GetStdHandle(-10);
                if (inH == IntPtr.Zero || inH == new IntPtr(-1)) throw new Exception("stdio 模式缺少 stdin 句柄");
                if (!DuplicateHandle(Process.GetCurrentProcess().Handle, inH, Process.GetCurrentProcess().Handle, out dupIn, 0, true, DUPLICATE_SAME_ACCESS))
                    throw new Exception("复制 stdin 句柄失败：" + Marshal.GetLastWin32Error());
                si.hStdInput = dupIn;
            }
            var outH = GetStdHandle(-11);
            var errH = GetStdHandle(-12);
            if (outH != IntPtr.Zero && outH != new IntPtr(-1))
            {
                if (!DuplicateHandle(Process.GetCurrentProcess().Handle, outH, Process.GetCurrentProcess().Handle, out dupOut, 0, true, DUPLICATE_SAME_ACCESS))
                    throw new Exception("复制 stdout 句柄失败：" + Marshal.GetLastWin32Error());
                si.hStdOutput = dupOut;
            }
            if (errH != IntPtr.Zero && errH != new IntPtr(-1))
            {
                if (!DuplicateHandle(Process.GetCurrentProcess().Handle, errH, Process.GetCurrentProcess().Handle, out dupErr, 0, true, DUPLICATE_SAME_ACCESS))
                    throw new Exception("复制 stderr 句柄失败：" + Marshal.GetLastWin32Error());
                si.hStdError = dupErr;
            }

            if (!OpenProcessToken(Process.GetCurrentProcess().Handle, TOKEN_ASSIGN_PRIMARY | TOKEN_DUPLICATE | TOKEN_QUERY, out baseToken))
                throw new Exception("OpenProcessToken 失败：" + Marshal.GetLastWin32Error());
            if (!CreateRestrictedToken(baseToken, DISABLE_MAX_PRIVILEGE, 0, IntPtr.Zero, 0, IntPtr.Zero, 0, IntPtr.Zero, out restricted))
                throw new Exception("CreateRestrictedToken 失败：" + Marshal.GetLastWin32Error());

            PROCESS_INFORMATION pi;
            // 外层再包一对引号：cmd /s 会剥首尾引号，包裹后保留命令内部的路径引号，
            // 避免含空格路径 + 尾随参数被截断（如 "...\User Data\...\codex.exe" --version）。
            string 命令行 = "cmd.exe /d /s /c \"" + 命令 + "\"";
            if (!CreateProcessAsUser(restricted, null, 命令行, IntPtr.Zero, IntPtr.Zero, true, CREATE_SUSPENDED | CREATE_NO_WINDOW, IntPtr.Zero, 工作目录, ref si, out pi))
                throw new Exception("CreateProcessAsUser(受限令牌) 失败：" + Marshal.GetLastWin32Error());

            if (!AssignProcessToJobObject(job, pi.hProcess))
            {
                TerminateJobObject(job, 1);
                throw new Exception("AssignProcessToJobObject 失败：" + Marshal.GetLastWin32Error());
            }
            ResumeThread(pi.hThread);

            uint 有效超时 = 超时毫秒 == 0 ? 0xFFFFFFFFu : 超时毫秒;
            uint wait = WaitForSingleObject(pi.hProcess, 有效超时);
            if (wait == WAIT_TIMEOUT)
            {
                超时 = true;
                TerminateJobObject(job, 124);
                WaitForSingleObject(pi.hProcess, 5000);
            }
            uint code;
            GetExitCodeProcess(pi.hProcess, out code);
            CloseHandle(pi.hThread);
            CloseHandle(pi.hProcess);
            return unchecked((int)code);
        }
        finally
        {
            if (restricted != IntPtr.Zero) CloseHandle(restricted);
            if (baseToken != IntPtr.Zero) CloseHandle(baseToken);
            if (dupIn != IntPtr.Zero) CloseHandle(dupIn);
            if (dupOut != IntPtr.Zero) CloseHandle(dupOut);
            if (dupErr != IntPtr.Zero) CloseHandle(dupErr);
            CloseHandle(job);
        }
    }

    public static int Main(string[] args)
    {
        string profile = 配置名;
        string cwd = "";
        string installDir = "";
        uint timeout = 120000;
        bool allowInternet = false;
        bool 标准输入 = false;
        bool lpac = false;
        bool 受限 = false;
        var command = new List<string>();
        var grantDirs = new List<string>();
        var grantFiles = new List<string>();

        try
        {
            for (int i = 0; i < args.Length; i++)
            {
                var a = args[i];
                if (a == "--") { for (int j = i + 1; j < args.Length; j++) command.Add(args[j]); break; }
                if (a == "--profile" && i + 1 < args.Length) { profile = args[++i]; continue; }
                if (a == "--cwd" && i + 1 < args.Length) { cwd = args[++i]; continue; }
                if (a == "--install-dir" && i + 1 < args.Length) { installDir = args[++i]; continue; }
                if (a == "--grant-dir" && i + 1 < args.Length) { grantDirs.Add(args[++i]); continue; }
                if (a == "--grant-file" && i + 1 < args.Length) { grantFiles.Add(args[++i]); continue; }
                if (a == "--stdio") { 标准输入 = true; continue; }
                if (a == "--lpac") { lpac = true; continue; }
                if (a == "--restricted") { 受限 = true; continue; }
                if (a == "--timeout-ms" && i + 1 < args.Length) { timeout = (uint)Math.Max(0, Math.Min(600000, int.Parse(args[++i]))); continue; }
                if (a == "--allow-internet" && i + 1 < args.Length) { allowInternet = args[++i] == "1"; continue; }
                错("未知参数：" + a);
                return 90;
            }
            if (string.IsNullOrWhiteSpace(cwd)) { 错("缺少 --cwd 工作目录"); return 90; }
            if (command.Count == 0) { 错("缺少 -- 命令"); return 90; }

            if (受限)
            {
                // 受限令牌模式：不派生 AppContainer SID、不改任何目录 ACL（无持久系统授权）。
                bool 受限超时 = false;
                int 受限码 = 执行受限(string.Join(" ", command.ToArray()), cwd, timeout, 标准输入, out 受限超时);
                if (受限超时) 错("命令执行超时（" + (timeout / 1000) + "s），已终止整个 Job");
                return 受限码;
            }

            IntPtr sid = 取配置Sid(profile);
            string sidText = Sid文本(sid);
            var 祖先Sid = new SecurityIdentifier(sidText);
            string aclOut;
            bool 已注册工作区 = false;
            var 已注册额外目录 = new System.Collections.Generic.List<string>();
            var 已注册额外文件 = new System.Collections.Generic.List<string>();
            var 已注册祖先 = new System.Collections.Generic.List<string>();
            int code = 124;
            bool 超时 = false;
            try
            {
                string 宿主错误;
                if (!确保宿主可访问(cwd, out 宿主错误))
                {
                    错(宿主错误 + "：" + cwd);
                    return 90;
                }
                引用注册(cwd, profile);
                已注册工作区 = true;
                // 工作区 ACE 会话内复用：首次授予后保留，后续命令只读根 DACL 判断，毫秒级返回。
                // 否则每条命令都要让 Windows 把可继承 ACE 传播到整个工作区（几万文件约 7s）再回收一次。
                // 递归 /T 更糟：会枚举 .git 临时文件，遇到文件消失直接整体失败。
                if (!工作区已授权(cwd, sidText))
                {
                    // 子项可能在 icacls 传播期间被 Git/构建临时文件删除；/C 继续处理，
                    // 只要根目录 ACE 已生效就放行，避免整条命令因一个瞬时文件失败。
                    int acl1 = 运行Icacls(cwd, "/grant|*" + sidText + ":(OI)(CI)M|/Q|/C", out aclOut);
                    if (acl1 != 0)
                    {
                        if (!工作区已授权(cwd, sidText))
                        {
                            错("工作区授权失败（icacls 退出码 " + acl1 + "）：" + aclOut);
                            return 90;
                        }
                        警("工作区授权部分子项失败，但根目录 ACE 已生效（icacls 退出码 " + acl1 + "）：" + aclOut);
                    }
                }

                // 祖先目录只授 RX（不带继承），让沙箱进程能逐级遍历并解析当前目录；
                // 否则 PowerShell 会把位置退回 C:\，所有相对路径都会指向错误的位置。
                // 盘符根通常不允许普通账户改 ACL，跳过即可，不影响目录解析。
                try
                {
                    string 完整 = Path.GetFullPath(cwd).TrimEnd('\\');
                    string 根 = (Path.GetPathRoot(完整) ?? "").TrimEnd('\\');
                    string 父 = Path.GetDirectoryName(完整);
                    while (!string.IsNullOrEmpty(父) && !string.Equals(父.TrimEnd('\\'), 根, StringComparison.OrdinalIgnoreCase))
                    {
                        if (!祖先已授权(父, 祖先Sid))
                        {
                            引用注册(父, profile);
                            string 祖先错误;
                            if (授权祖先(父, 祖先Sid, out 祖先错误)) 已注册祖先.Add(父);
                            else
                            {
                                引用释放(父, profile);
                                警("上级目录授权失败：" + 父 + " " + 祖先错误);
                            }
                        }
                        父 = Path.GetDirectoryName(父);
                    }
                }
                catch (Exception e)
                {
                    警("上级目录授权异常：" + e.Message);
                }

                foreach (var 目录 in grantDirs)
                {
                    if (string.IsNullOrWhiteSpace(目录)) continue;
                    string 完整目录;
                    try { 完整目录 = Path.GetFullPath(目录); }
                    catch { 错("授权目录无效：" + 目录); return 90; }
                    if (!Directory.Exists(完整目录)) { 错("授权目录不存在：" + 完整目录); return 90; }
                    if (string.Equals(完整目录.TrimEnd('\\'), Path.GetFullPath(cwd).TrimEnd('\\'), StringComparison.OrdinalIgnoreCase)) continue;
                    bool 已注册过 = false;
                    foreach (var 项 in 已注册额外目录)
                    {
                        if (string.Equals(项, 完整目录, StringComparison.OrdinalIgnoreCase)) { 已注册过 = true; break; }
                    }
                    if (已注册过) continue;
                    引用注册(完整目录, profile);
                    已注册额外目录.Add(完整目录);
                    // 同样只写根目录 ACE，靠继承覆盖已有子项，避免大目录递归授权拖慢启动。
                    int acl2 = 运行Icacls(完整目录, "/grant|*" + sidText + ":(OI)(CI)M|/Q|/C", out aclOut);
                    if (acl2 != 0)
                    {
                        if (!工作区已授权(完整目录, sidText))
                        {
                            错("执行目录授权失败（icacls 退出码 " + acl2 + "）：" + aclOut);
                            return 90;
                        }
                        警("执行目录授权部分子项失败，但根目录 ACE 已生效（icacls 退出码 " + acl2 + "）：" + aclOut);
                    }
                }

                foreach (var 文件 in grantFiles)
                {
                    if (string.IsNullOrWhiteSpace(文件)) continue;
                    string 完整文件;
                    try { 完整文件 = Path.GetFullPath(文件); }
                    catch { 错("授权文件无效：" + 文件); return 90; }
                    if (!File.Exists(完整文件)) { 错("授权文件不存在：" + 完整文件); return 90; }
                    bool 已注册过 = false;
                    foreach (var 项 in 已注册额外文件)
                    {
                        if (string.Equals(项, 完整文件, StringComparison.OrdinalIgnoreCase)) { 已注册过 = true; break; }
                    }
                    if (已注册过) continue;
                    引用注册(完整文件, profile);
                    已注册额外文件.Add(完整文件);
                    int acl3 = 运行Icacls(完整文件, "/grant|*" + sidText + ":RX|/Q", out aclOut);
                    if (acl3 != 0)
                    {
                        错("执行文件授权失败（icacls 退出码 " + acl3 + "）：" + aclOut);
                        return 90;
                    }
                }

                if (!string.IsNullOrWhiteSpace(installDir))
                {
                    // 运行时目录只读授权保留：node/python 动辄上千个文件，每次启动递归授权/回收
                    // 会让 MCP 连接多等十几秒。ACE 只授给本沙箱 SID 且仅 RX，不授予写权限。
                    string installAclError;
                    if (!改安装目录Acl(installDir, sid, true, out installAclError))
                    {
                        错("安装目录授权失败：" + installAclError);
                        return 90;
                    }
                }

                code = 执行(sid, profile, allowInternet, 标准输入, lpac, string.Join(" ", command.ToArray()), cwd, timeout, out 超时);
            }
            finally
            {
                // 只有最后一个存活使用者才移除额外目录/文件的 ACE；工作区 ACE 保留复用，
                // 与安装目录 RX 授权同一策略，避免下一条命令再付一次全量传播成本。
                if (已注册工作区) 引用释放(cwd, profile);
                foreach (var 祖先 in 已注册祖先)
                {
                    if (引用释放(祖先, profile))
                        撤销祖先(祖先, 祖先Sid);
                }
                foreach (var 目录 in 已注册额外目录)
                {
                    if (引用释放(目录, profile))
                        移除授权(目录, sidText, false);
                }
                foreach (var 文件 in 已注册额外文件)
                {
                    if (引用释放(文件, profile))
                        移除授权(文件, sidText, false);
                }
                FreeSid(sid);
            }

            if (超时) 错("命令执行超时（" + (timeout / 1000) + "s），已终止整个 Job");
            return code;
        }
        catch (Exception e)
        {
            错(e.Message);
            return 90;
        }
    }
}
