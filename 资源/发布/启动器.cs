using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;

/**
 * 神识生产发布启动器。
 *
 * 职责：
 * 1. 读取 当前.json / 上一个.json，校验清单哈希与入口文件哈希。
 * 2. 启动当前 release，等待主程序写入 XM_RELEASE_READY_FILE 就绪标记。
 * 3. 启动失败或短时间崩溃时切回上一个 release；不修改 release 内容。
 * 4. 所有动作写 数据根/运行/启动器.log，回滚写 运行/回滚.json。
 *
 * 该文件是 L1 发布层，禁止被进化候选修改。
 */
public class 发布启动器
{
    static readonly JavaScriptSerializer JSON = new JavaScriptSerializer();
    static readonly Encoding UTF8 = new UTF8Encoding(false);
    static string 根目录 = "";
    static string 运行目录 = "";
    static string 日志文件 = "";
    static string 数据根缓存 = "";

    sealed class 指针
    {
        public string 版本id = "";
        public string 版本 = "";
        public string 入口 = "";
        public string 清单 = "";
        public string 清单哈希 = "";
    }

    sealed class 启动结果
    {
        public bool 成功;
        public bool 已就绪;
        public string 说明 = "";
    }

    static void 日志(string 文本)
    {
        try
        {
            Directory.CreateDirectory(运行目录);
            File.AppendAllText(
                日志文件,
                DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss.fff") + " " + 文本 + Environment.NewLine,
                UTF8
            );
        }
        catch
        {
            // 启动器日志失败不能反过来阻断启动
        }
    }

    static void 弹窗(string 文本)
    {
        try
        {
            MessageBox.Show(文本, "神识启动器", MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
        catch
        {
        }
    }

    static string 读文本(string 文件)
    {
        return File.ReadAllText(文件, Encoding.UTF8);
    }

    static Dictionary<string, object> 读对象(string 文件)
    {
        return JSON.Deserialize<Dictionary<string, object>>(读文本(文件));
    }

    static string 字符串(Dictionary<string, object> 对象, string 键)
    {
        object 值;
        if (对象 == null || !对象.TryGetValue(键, out 值) || 值 == null) return "";
        return Convert.ToString(值, System.Globalization.CultureInfo.InvariantCulture).Trim();
    }

    static string 安全路径(string 相对)
    {
        string 结果 = Path.GetFullPath(Path.Combine(根目录, 相对.Replace('/', Path.DirectorySeparatorChar)));
        string 前缀 = 根目录.TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar;
        if (!结果.StartsWith(前缀, StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException("路径越界：" + 相对);
        return 结果;
    }

    /** 安装器内置基线：应用根就是安装目录，入口固定为 ../../神识.exe。 */
    static bool 是内置入口(string 入口)
    {
        return string.Equals(入口, "../../神识.exe", StringComparison.OrdinalIgnoreCase);
    }

    /** 入口真实路径；内置基线允许跳出 发布包\自治，但仍限定在安装目录。 */
    static string 入口实际路径(指针 值)
    {
        if (!是内置入口(值.入口)) return 安全路径(值.入口);
        string 安装根 = Path.GetFullPath(Path.Combine(根目录, "..", ".."));
        return Path.Combine(安装根, "神识.exe");
    }

    /** 普通 release 的版本目录；内置基线是安装根。 */
    static string 版本实际目录(指针 值)
    {
        if (是内置入口(值.入口)) return Path.GetFullPath(Path.Combine(根目录, "..", ".."));
        return Path.GetDirectoryName(入口实际路径(值));
    }

    static string 计算哈希(string 文件)
    {
        using (var 流 = new FileStream(文件, FileMode.Open, FileAccess.Read, FileShare.Read))
        using (var 哈希 = SHA256.Create())
        {
            byte[] 结果 = 哈希.ComputeHash(流);
            var 文本 = new StringBuilder(结果.Length * 2);
            foreach (byte 字节 in 结果) 文本.Append(字节.ToString("x2"));
            return 文本.ToString();
        }
    }

    static bool 同哈希(string 甲, string 乙)
    {
        return string.Equals(甲 ?? "", 乙 ?? "", StringComparison.OrdinalIgnoreCase);
    }

    static 指针 读取指针(string 文件, string 名称)
    {
        if (!File.Exists(文件))
        {
            if (名称 == "上一个") return null;
            throw new FileNotFoundException("缺少 " + 名称 + " 指针", 文件);
        }

        var 对象 = 读对象(文件);
        var 结果 = new 指针
        {
            版本id = 字符串(对象, "版本id"),
            版本 = 字符串(对象, "版本"),
            入口 = 字符串(对象, "入口"),
            清单 = 字符串(对象, "清单"),
            清单哈希 = 字符串(对象, "清单哈希")
        };
        if (结果.版本id.Length == 0) throw new InvalidDataException(名称 + " 指针缺少版本id");
        if (结果.入口.Length == 0 || 结果.清单.Length == 0) throw new InvalidDataException(名称 + " 指针缺少入口或清单");
        if (!结果.入口.StartsWith("releases/", StringComparison.OrdinalIgnoreCase)
            && !是内置入口(结果.入口))
            throw new InvalidDataException(名称 + " 入口不在 releases 下");
        if (!结果.清单.StartsWith("元数据/", StringComparison.OrdinalIgnoreCase))
            throw new InvalidDataException(名称 + " 清单不在 元数据 下");

        日志("读取" + 名称 + "指针：" + 结果.版本id);
        return 结果;
    }

    static void 校验指针(指针 值, string 名称)
    {
        string 清单路径 = 安全路径(值.清单);
        if (!File.Exists(清单路径)) throw new FileNotFoundException(名称 + " 清单不存在", 清单路径);

        string 实际清单哈希 = 计算哈希(清单路径);
        if (!同哈希(实际清单哈希, 值.清单哈希))
            throw new InvalidDataException(名称 + " 清单哈希不匹配：" + 值.版本id);

        var 清单 = 读对象(清单路径);
        string 清单版本id = 字符串(清单, "版本id");
        if (!string.Equals(清单版本id, 值.版本id, StringComparison.Ordinal))
            throw new InvalidDataException(名称 + " 清单版本id 与指针不一致");

        object 原始文件哈希;
        if (!清单.TryGetValue("文件哈希", out 原始文件哈希) || !(原始文件哈希 is Dictionary<string, object>))
            throw new InvalidDataException(名称 + " 清单缺少文件哈希");

        var 文件哈希 = (Dictionary<string, object>)原始文件哈希;
        string 入口相对 = 字符串(清单, "入口");
        string 应用包相对 = 字符串(清单, "应用包");
        if (入口相对.Length == 0 || 应用包相对.Length == 0)
            throw new InvalidDataException(名称 + " 清单缺少入口或应用包");

        string 版本目录 = 版本实际目录(值);
        string 入口路径 = 入口实际路径(值);
        string 应用包路径 = Path.GetFullPath(Path.Combine(版本目录, 应用包相对.Replace('/', Path.DirectorySeparatorChar)));
        string 版本前缀 = 版本目录.TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar;
        if (!入口路径.StartsWith(版本前缀, StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException(名称 + " 入口越界");
        if (!应用包路径.StartsWith(版本前缀, StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException(名称 + " 应用包越界");
        if (!File.Exists(入口路径)) throw new FileNotFoundException(名称 + " 入口不存在", 入口路径);
        if (!File.Exists(应用包路径)) throw new FileNotFoundException(名称 + " 应用包不存在", 应用包路径);

        // 安装器内置基线：electron-builder 会在 afterPack 之后重写 Electron 外壳资源
        // （图标/版本/清单），外壳哈希天然会变；应用包 app.asar 哈希仍必须一致。
        if (!是内置入口(值.入口))
        {
            校验文件哈希(文件哈希, "神识.exe", 入口路径, 名称 + " 入口");
        }
        else
        {
            日志(名称 + " 为安装器内置基线，跳过 Electron 外壳哈希，仅校验应用包");
        }
        校验文件哈希(文件哈希, 应用包相对.Replace('\\', '/'), 应用包路径, 名称 + " 应用包");
        日志(名称 + "清单校验通过：" + 值.版本id);
    }

    static void 校验文件哈希(Dictionary<string, object> 文件哈希, string 相对, string 路径, string 标签)
    {
        object 原始;
        if (!文件哈希.TryGetValue(相对, out 原始) || !(原始 is Dictionary<string, object>))
            throw new InvalidDataException(标签 + " 没有清单记录：" + 相对);
        var 记录 = (Dictionary<string, object>)原始;
        var 信息 = new FileInfo(路径);
        object 大小;
        if (!记录.TryGetValue("大小", out 大小) || Convert.ToInt64(大小) != 信息.Length)
            throw new InvalidDataException(标签 + " 文件大小不一致：" + 相对);
        string 期望 = 字符串(记录, "sha256");
        if (!同哈希(计算哈希(路径), 期望))
            throw new InvalidDataException(标签 + " 文件哈希不一致：" + 相对);
    }

    /** 安装目录不可写时使用的用户数据根；与主程序 Electron userData 分离，避免漫游配置污染。 */
    static string 用户数据根()
    {
        string 根 = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        if (string.IsNullOrEmpty(根))
        {
            根 = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
        }
        return Path.Combine(根, "神识", "设置");
    }

    /** 真实写入探针；只创建目录不算可写，ACL 拒绝写入时仍会在写文件阶段失败。 */
    static bool 可写目录(string 目录)
    {
        try
        {
            Directory.CreateDirectory(目录);
            string 探针 = Path.Combine(
                目录,
                ".写入检测-" + Process.GetCurrentProcess().Id + "-" + DateTime.UtcNow.Ticks
            );
            File.WriteAllText(探针, "ok", UTF8);
            File.Delete(探针);
            return true;
        }
        catch
        {
            return false;
        }
    }

    static string 数据根()
    {
        if (数据根缓存.Length > 0) return 数据根缓存;

        string 定位 = Path.Combine(根目录, "数据位置.json");
        try
        {
            if (File.Exists(定位))
            {
                var 对象 = 读对象(定位);
                string 配置 = 字符串(对象, "数据根目录");
                if (配置.Length > 0 && Path.IsPathRooted(配置))
                {
                    string 配置根 = Path.GetFullPath(配置);
                    if (可写目录(配置根))
                    {
                        数据根缓存 = 配置根;
                        return 数据根缓存;
                    }
                }
            }
        }
        catch
        {
            // 定位文件不可读时继续走默认规则；日志目录此时尚未确定，不能调用 日志。
        }

        // 发布根默认在 <安装目录>\发布包\自治；数据仍优先落在安装根\设置，
        // 只有安装目录确实不可写时才退回用户数据目录。这样旧数据不会因升级丢失，
        // 也能覆盖 Program Files、只读 ACL 或 per-machine 安装。
        try
        {
            string 发布包目录 = Path.GetFullPath(Path.Combine(根目录, ".."));
            if (string.Equals(Path.GetFileName(发布包目录), "发布包", StringComparison.OrdinalIgnoreCase))
            {
                string 安装根 = Path.GetFullPath(Path.Combine(发布包目录, ".."));
                string 安装数据 = Path.Combine(安装根, "设置");
                if (可写目录(安装数据))
                {
                    数据根缓存 = 安装数据;
                    return 数据根缓存;
                }
            }
        }
        catch
        {
        }

        string 备用 = 用户数据根();
        try
        {
            Directory.CreateDirectory(备用);
        }
        catch
        {
            备用 = Path.Combine(Path.GetTempPath(), "神识-设置-" + Process.GetCurrentProcess().Id);
            Directory.CreateDirectory(备用);
        }
        数据根缓存 = 备用;
        return 数据根缓存;
    }

    /** 当前版本的观察截止时间（Unix 毫秒）；0 表示没有观察窗口 */
    static long 读取观察截止(string 版本id)
    {
        try
        {
            string 文件 = Path.Combine(根目录, "发布配置.json");
            if (!File.Exists(文件)) return 0;
            var 对象 = 读对象(文件);
            if (!string.Equals(字符串(对象, "版本id"), 版本id, StringComparison.Ordinal)) return 0;
            object 原始;
            if (!对象.TryGetValue("观察截止", out 原始) || 原始 == null) return 0;
            return Convert.ToInt64(原始, System.Globalization.CultureInfo.InvariantCulture);
        }
        catch (Exception 错误)
        {
            日志("读取发布观察配置失败：" + 错误.Message);
            return 0;
        }
    }

    /** 回滚后清掉观察窗口，避免上一版被错误套用失败版本的时间 */
    static void 清除观察配置()
    {
        try
        {
            string 文件 = Path.Combine(根目录, "发布配置.json");
            File.WriteAllText(
                文件,
                JSON.Serialize(new Dictionary<string, object>
                {
                    { "版本id", "" },
                    { "观察秒", 0 },
                    { "自动回滚", false },
                    { "观察截止", 0 }
                }),
                UTF8
            );
        }
        catch (Exception 错误)
        {
            日志("清除观察配置失败：" + 错误.Message);
        }
    }

    static long 当前Unix毫秒()
    {
        return (long)(DateTime.UtcNow - new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc)).TotalMilliseconds;
    }

    static string 原始指针字段(string 文件, string 键)
    {
        try
        {
            if (!File.Exists(文件)) return "";
            return 字符串(读对象(文件), 键);
        }
        catch
        {
            return "";
        }
    }

    static void 终止进程树(int 进程id)
    {
        try
        {
            var 信息 = new ProcessStartInfo("taskkill", "/PID " + 进程id + " /T /F");
            信息.UseShellExecute = false;
            信息.CreateNoWindow = true;
            using (var 进程 = Process.Start(信息))
            {
                if (进程 != null) 进程.WaitForExit(5000);
            }
        }
        catch (Exception 错误)
        {
            日志("终止进程树失败：" + 错误.Message);
        }
    }

    static 启动结果 启动(指针 值)
    {
        var 结果 = new 启动结果();
        string 入口路径;
        try
        {
            校验指针(值, "当前");
            入口路径 = 入口实际路径(值);
        }
        catch (Exception 错误)
        {
            结果.说明 = "当前版本校验失败：" + 错误.Message;
            日志(结果.说明);
            return 结果;
        }

        string 数据目录 = 数据根();
        try
        {
            Directory.CreateDirectory(数据目录);
            Directory.CreateDirectory(运行目录);
        }
        catch (Exception 错误)
        {
            结果.说明 = "创建运行/数据目录失败：" + 错误.Message;
            日志(结果.说明);
            return 结果;
        }
        string 就绪文件 = Path.Combine(运行目录, "就绪-" + 值.版本id + ".json");
        try
        {
            if (File.Exists(就绪文件)) File.Delete(就绪文件);
        }
        catch
        {
        }

        var 启动信息 = new ProcessStartInfo(入口路径);
        启动信息.WorkingDirectory = 数据目录;
        启动信息.UseShellExecute = false;
        启动信息.EnvironmentVariables["XM_DATA_ROOT"] = 数据目录;
        启动信息.EnvironmentVariables["XM_RELEASE_ID"] = 值.版本id;
        启动信息.EnvironmentVariables["XM_RELEASE_READY_FILE"] = 就绪文件;
        启动信息.EnvironmentVariables["XM_RELEASE_ROOT"] = 根目录;

        Process 应用;
        try
        {
            应用 = Process.Start(启动信息);
        }
        catch (Exception 错误)
        {
            结果.说明 = "启动进程失败：" + 错误.Message;
            日志(结果.说明);
            return 结果;
        }
        if (应用 == null)
        {
            结果.说明 = "启动进程没有返回句柄";
            日志(结果.说明);
            return 结果;
        }

        DateTime 开始 = DateTime.UtcNow;
        long 观察截止时刻 = 读取观察截止(值.版本id);
        日志("已启动 " + 值.版本id + "，PID=" + 应用.Id + "，数据根=" + 数据目录 + (观察截止时刻 > 0 ? "，观察截止=" + 观察截止时刻 : ""));

        bool 已就绪 = false;
        while ((DateTime.UtcNow - 开始).TotalSeconds < 60)
        {
            if (应用.HasExited) break;
            if (File.Exists(就绪文件))
            {
                try
                {
                    var 标记 = 读对象(就绪文件);
                    string 标记版本 = 字符串(标记, "releaseId");
                    object 原始ok;
                    bool ok = 标记.TryGetValue("ok", out 原始ok) && Convert.ToBoolean(原始ok);
                    if (ok && (标记版本.Length == 0 || string.Equals(标记版本, 值.版本id, StringComparison.Ordinal)))
                    {
                        已就绪 = true;
                        break;
                    }
                }
                catch (Exception 错误)
                {
                    日志("读取就绪标记失败：" + 错误.Message);
                }
            }
            Thread.Sleep(200);
        }

        if (!已就绪)
        {
            int 退出码 = 应用.HasExited ? 应用.ExitCode : -1;
            结果.说明 = 应用.HasExited
                ? "启动后提前退出，退出码 " + 退出码
                : "等待就绪超时（60秒）";
            日志(结果.说明);
            if (!应用.HasExited) 终止进程树(应用.Id);
            return 结果;
        }

        结果.成功 = true;
        结果.已就绪 = true;
        日志("应用已就绪：" + 值.版本id + "，PID=" + 应用.Id);
        try
        {
            File.WriteAllText(
                Path.Combine(运行目录, "最近启动.json"),
                JSON.Serialize(new Dictionary<string, object>
                {
                    { "版本id", 值.版本id },
                    { "版本", 值.版本 },
                    { "pid", 应用.Id },
                    { "数据根", 数据目录 },
                    { "时间", DateTime.Now.ToString("o") }
                }),
                UTF8
            );
        }
        catch
        {
        }

        try
        {
            应用.WaitForExit();
        }
        catch (Exception 错误)
        {
            日志("等待应用退出失败：" + 错误.Message);
            return 结果;
        }

        double 运行秒 = (DateTime.UtcNow - 开始).TotalSeconds;
        bool 观察期内 = 观察截止时刻 > 0 && 当前Unix毫秒() < 观察截止时刻;
        if (应用.ExitCode != 0 && (运行秒 < 60 || 观察期内))
        {
            结果.成功 = false;
            结果.说明 = 观察期内
                ? "观察窗口内崩溃，退出码 " + 应用.ExitCode + "，运行 " + Math.Round(运行秒) + " 秒"
                : "就绪后短时间崩溃，退出码 " + 应用.ExitCode + "，运行 " + Math.Round(运行秒) + " 秒";
            日志(结果.说明);
            return 结果;
        }

        日志("应用正常退出：" + 值.版本id + "，运行 " + Math.Round(运行秒) + " 秒");
        结果.成功 = true;
        return 结果;
    }

    static void 写指针(string 文件, 指针 值)
    {
        var 对象 = new Dictionary<string, object>
        {
            { "版本", 值.版本 },
            { "版本id", 值.版本id },
            { "清单", 值.清单 },
            { "清单哈希", 值.清单哈希 },
            { "入口", 值.入口 },
            { "创建时间", DateTime.Now.ToString("o") }
        };
        string 临时 = 文件 + "." + Process.GetCurrentProcess().Id + ".tmp";
        File.WriteAllText(临时, JSON.Serialize(对象), UTF8);
        if (File.Exists(文件)) File.Delete(文件);
        File.Move(临时, 文件);
    }

    static void 记录回滚(指针 失败版本, 指针 回退版本, string 原因)
    {
        try
        {
            File.WriteAllText(
                Path.Combine(运行目录, "回滚.json"),
                JSON.Serialize(new Dictionary<string, object>
                {
                    { "失败版本id", 失败版本.版本id },
                    { "回退版本id", 回退版本.版本id },
                    { "原因", 原因 },
                    { "时间", DateTime.Now.ToString("o") }
                }),
                UTF8
            );
        }
        catch
        {
        }
    }

    static bool 有其它实例()
    {
        try
        {
            foreach (var 进程 in Process.GetProcessesByName("神识"))
            {
                if (进程.Id != Process.GetCurrentProcess().Id) return true;
            }
        }
        catch
        {
        }
        return false;
    }

    [STAThread]
    public static int Main(string[] args)
    {
        根目录 = Path.GetFullPath(AppDomain.CurrentDomain.BaseDirectory);
        string 数据目录 = 数据根();
        运行目录 = Path.Combine(数据目录, "运行");
        日志文件 = Path.Combine(运行目录, "启动器.log");
        try
        {
            Directory.CreateDirectory(运行目录);
        }
        catch
        {
            运行目录 = Path.Combine(
                Path.GetTempPath(),
                "神识-运行-" + Process.GetCurrentProcess().Id
            );
            Directory.CreateDirectory(运行目录);
            日志文件 = Path.Combine(运行目录, "启动器.log");
        }
        bool 仅检查 = Array.IndexOf(args, "--check") >= 0;
        日志("启动器开始，根目录=" + 根目录 + (仅检查 ? "（仅检查）" : ""));

        if (!仅检查 && 有其它实例())
        {
            日志("检测到已有神识进程，启动器退出，避免双实例覆盖");
            return 0;
        }

        string 当前文件 = Path.Combine(根目录, "当前.json");
        string 上一个文件 = Path.Combine(根目录, "上一个.json");
        指针 当前 = null;
        指针 上一个 = null;
        string 当前错误 = "";

        try
        {
            当前 = 读取指针(当前文件, "当前");
            校验指针(当前, "当前");
        }
        catch (Exception 错误)
        {
            当前错误 = 错误.Message;
            日志("当前指针不可用：" + 当前错误);
            当前 = null;
        }

        try
        {
            上一个 = 读取指针(上一个文件, "上一个");
            if (上一个 != null) 校验指针(上一个, "上一个");
        }
        catch (Exception 错误)
        {
            日志("上一个指针不可用：" + 错误.Message);
            上一个 = null;
        }

        if (仅检查)
        {
            bool 可用 = 当前 != null || 上一个 != null;
            日志("仅检查完成，当前=" + (当前 == null ? "无" : 当前.版本id) + "，上一个=" + (上一个 == null ? "无" : 上一个.版本id) + "，可用=" + 可用);
            return 可用 ? 0 : 1;
        }

        if (当前 == null && 上一个 == null)
        {
            日志("没有可用的 release");
            弹窗("没有可用的神识 release。请检查 当前.json / 上一个.json 与 元数据 清单。");
            return 1;
        }

        if (当前 == null && 上一个 != null)
        {
            日志("当前指针不可用，直接改用上一个：" + 上一个.版本id);
            var 失败指针 = new 指针
            {
                版本 = 原始指针字段(当前文件, "版本"),
                版本id = 原始指针字段(当前文件, "版本id")
            };
            if (失败指针.版本id.Length == 0) 失败指针.版本id = "不可用";
            记录回滚(失败指针, 上一个, "当前指针不可用：" + 当前错误);
            写指针(当前文件, 上一个);
            清除观察配置();
            try
            {
                if (File.Exists(上一个文件)) File.Delete(上一个文件);
            }
            catch
            {
            }
            当前 = 上一个;
        }

        if (当前 != null)
        {
            var 结果 = 启动(当前);
            if (结果.成功) return 0;
            日志("当前版本启动失败：" + 结果.说明);
            if (上一个 == null || 上一个.版本id == 当前.版本id)
            {
                弹窗("神识当前版本启动失败，且没有可回退的上一版。\r\n\r\n" + 结果.说明);
                return 1;
            }

            记录回滚(当前, 上一个, 结果.说明);
            写指针(当前文件, 上一个);
            清除观察配置();
            try
            {
                if (File.Exists(上一个文件)) File.Delete(上一个文件);
            }
            catch
            {
            }
            日志("已回滚到：" + 上一个.版本id);
        }

        var 回退结果 = 启动(上一个);
        if (回退结果.成功)
        {
            日志("上一版已启动：" + 上一个.版本id);
            return 0;
        }

        日志("上一版也启动失败：" + 回退结果.说明);
        弹窗("神识当前版本和上一版都无法启动。\r\n\r\n" + 回退结果.说明 + "\r\n\r\n请查看 运行/启动器.log。");
        return 1;
    }
}
