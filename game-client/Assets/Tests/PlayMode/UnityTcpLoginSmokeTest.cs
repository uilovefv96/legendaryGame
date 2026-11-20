using System.Collections;
using UnityEngine;
using UnityEngine.SceneManagement;
using UnityEngine.TestTools;
using NUnit.Framework;
using Legendary.Client.App;

public sealed class UnityTcpLoginSmokeTest
{
    [UnityTest]
    public IEnumerator MainSceneLogsInAndEntersScene()
    {
        int port = UnityTcpTestSettings.RequirePort();
        yield return UnityTcpTestSettings.LoadMain(9000, autoConnect: false);
        GameClientBootstrap bootstrap = Object.FindFirstObjectByType<GameClientBootstrap>();
        Assert.That(bootstrap, Is.Not.Null);
        try
        {
            Assert.That(bootstrap.IsConnected, Is.False, "试玩场景应等待主动登录");
            Assert.That(bootstrap.TryLogin("   ", port.ToString()), Is.False, "空白账号不能连接");
            string account = "demo-" + System.Guid.NewGuid().ToString("N").Substring(0, 12);
            Assert.That(bootstrap.TryLogin(account, "65536"), Is.False, "非法端口不能连接");
            Assert.That(bootstrap.TryLogin(account, port.ToString()), Is.True);
            Assert.That(bootstrap.TryLogin("another-account", port.ToString()), Is.False, "连接中不能重复提交");
            yield return VerifyBattle(bootstrap);
        }
        finally
        {
            bootstrap.Disconnect();
        }
    }

    private static IEnumerator VerifyBattle(GameClientBootstrap bootstrap)
    {
        float deadline = Time.realtimeSinceStartup + 8f;
        while (!bootstrap.SceneReady && Time.realtimeSinceStartup < deadline)
        {
            yield return null;
        }

        Assert.That(bootstrap.IsConnected, Is.True);
        Assert.That(bootstrap.LoginSucceeded, Is.True);
        Assert.That(bootstrap.SceneReady, Is.True);
        Assert.That(bootstrap.SceneState.SceneId, Is.EqualTo("default-scene"));
        GameObject localPlayer = GameObject.Find("LocalPlayer");
        Assert.That(localPlayer, Is.Not.Null);
        Assert.That(localPlayer.transform.position, Is.EqualTo(new Vector3(0f, 0f, 0f)));
        GameObject monster = GameObject.Find("Monster-monster-001-HP-20");
        Assert.That(monster, Is.Not.Null, "战斗测试需要全新服务端的满血怪物");
        Assert.That(bootstrap.LastRewardText, Is.Empty);

        bootstrap.SendMove(Legendary.Protocol.Direction.Right);
        deadline = Time.realtimeSinceStartup + 8f;
        while (localPlayer.transform.position.x < 1f && Time.realtimeSinceStartup < deadline)
        {
            yield return null;
        }

        Assert.That(localPlayer.transform.position, Is.EqualTo(new Vector3(1f, 0f, 0f)));

        bootstrap.SendMove(Legendary.Protocol.Direction.Left);
        deadline = Time.realtimeSinceStartup + 8f;
        while (localPlayer.transform.position.x > 0f && Time.realtimeSinceStartup < deadline)
        {
            yield return null;
        }
        Assert.That(localPlayer.transform.position, Is.EqualTo(Vector3.zero));
        bootstrap.SendAttack(Legendary.Protocol.Direction.Right);
        deadline = Time.realtimeSinceStartup + 8f;
        while (monster.name != "Monster-monster-001-HP-10" && Time.realtimeSinceStartup < deadline)
            yield return null;
        Assert.That(monster.name, Is.EqualTo("Monster-monster-001-HP-10"));
        Assert.That(bootstrap.LastRewardText, Is.Empty, "未击杀不发奖励");
        // 普攻冷却为两个服务端 Tick；等待真实时间，不依赖 Unity 的 timeScale。
        yield return new WaitForSecondsRealtime(0.2f);
        bootstrap.SendAttack(Legendary.Protocol.Direction.Right);
        deadline = Time.realtimeSinceStartup + 8f;
        while ((monster != null || string.IsNullOrEmpty(bootstrap.LastRewardText))
            && Time.realtimeSinceStartup < deadline)
        {
            yield return null;
        }

        Assert.That(bootstrap.SceneState.Monsters.ContainsKey("monster-001"), Is.False);
        Assert.That(monster == null, Is.True, "原怪物视图应销毁，而不只是改名");
        Assert.That(bootstrap.LastRewardText, Is.EqualTo("奖励：经验 +100，金币 +10"));
    }
}

internal static class UnityTcpTestSettings
{
    internal static int RequirePort()
    {
        string value = System.Environment.GetEnvironmentVariable("LEGENDARY_TEST_PORT");
        if (string.IsNullOrEmpty(value))
            Assert.Ignore("启动独立 Java 测试服务端后设置 LEGENDARY_TEST_PORT。");
        bool valid = int.TryParse(value, out int port) && port >= 1 && port <= 65535;
        Assert.That(valid, Is.True, "LEGENDARY_TEST_PORT 必须是 1 到 65535 的整数");
        return port;
    }

    internal static void Configure(GameClientBootstrap client, int port)
    {
        client.ConfigureForTest("127.0.0.1", port, "unity-" + System.Guid.NewGuid().ToString("N").Substring(0, 12));
    }

    internal static IEnumerator LoadMain(int port, bool autoConnect = true)
    {
        // sceneLoaded 在 Start 之前触发，可以覆盖测试端口而不修改日常试玩配置。
        void ConfigureBeforeStart(Scene scene, LoadSceneMode mode) =>
            Object.FindFirstObjectByType<GameClientBootstrap>().ConfigureForTest("127.0.0.1", port,
                "unity-" + System.Guid.NewGuid().ToString("N").Substring(0, 12), autoConnect);

        SceneManager.sceneLoaded += ConfigureBeforeStart;
        try
        {
            yield return SceneManager.LoadSceneAsync("Assets/Scenes/Main.unity");
        }
        finally
        {
            SceneManager.sceneLoaded -= ConfigureBeforeStart;
        }
    }
}
