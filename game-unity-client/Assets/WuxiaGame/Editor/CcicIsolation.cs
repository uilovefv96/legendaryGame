using System;
using System.IO;
using System.Linq;
using System.Reflection;
using UnityEditor;
using UnityEditor.Build;
using UnityEngine;

namespace WuxiaGame.Editor
{
    public sealed class CcicIsolation : IFilterBuildAssemblies
    {
        public int callbackOrder => 0;

        // B1 只在编辑器导入角色。若后续玩法启用 Timeline，需同步解除此项隔离。
        public string[] OnFilterAssemblies(BuildOptions options, string[] assemblies)
        {
            var player = assemblies.Where(path => Path.GetFileName(path) is not
                ("soupday.cc3_unity_tools.runtime.dll" or "Unity.Timeline.dll")).ToArray();
            Debug.Log($"CCIC Player 排除程序集：{string.Join(", ", assemblies.Except(player).Select(Path.GetFileName))}");
            return player;
        }

        // 只读探测，不打开窗口，也不向 Assets 解包示例、运行时和材质。
        public static void Verify()
        {
            var editor = Assembly.Load("soupday.cc3_unity_tools.editor");
            Type ImportType(string name) => editor.GetType("Reallusion.Import." + name, true);
            var menu = ImportType("ImporterMenu").GetMethod("InitCC3ImportGUI")?.GetCustomAttribute<MenuItem>();
            var window = ImportType("ImporterWindow");
            var pipeline = ImportType("Pipeline");
            var util = ImportType("ShaderPackageUtil");
            var urp = UnityEditor.PackageManager.PackageInfo.FindForAssembly(
                typeof(UnityEngine.Rendering.Universal.UniversalRenderPipelineAsset).Assembly);
            var kind = Enum.Parse(util.GetNestedType("InstalledPipeline"), "URP");
            var variant = util.GetMethod("GetVersion").Invoke(null, new object[] { kind, new Version(urp.version) });
            var version = pipeline.GetField("VERSION").GetRawConstantValue();
            if (menu?.menuItem != "Reallusion/Import Characters" || !window.IsSubclassOf(typeof(EditorWindow)) ||
                !Equals(version, "2.2.7") || !(bool)pipeline.GetProperty("isURP17").GetValue(null) ||
                variant.ToString() != "URP17")
                throw new BuildFailedException($"CCiC {version} 导入器或 URP {urp.version} 匹配失败：{variant}");
            Debug.Log($"CCIC {version} menu={menu.menuItem} window={window.FullName} URP={urp.version} variant={variant}");
        }
    }
}
