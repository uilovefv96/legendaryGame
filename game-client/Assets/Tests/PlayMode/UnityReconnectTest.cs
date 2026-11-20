using System;
using System.Collections;
using Legendary.Client.App;
using Legendary.Protocol;
using NUnit.Framework;
using UnityEngine;
using UnityEngine.TestTools;
using Object = UnityEngine.Object;

public sealed class UnityReconnectTest
{
    [UnityTest]
    public IEnumerator SameAccountRecoversPositionAndCanMoveAgain()
    {
        if (!int.TryParse(Environment.GetEnvironmentVariable("LEGENDARY_TEST_PORT"), out int port))
            Assert.Ignore("启动独立 Java 测试服务端后设置 LEGENDARY_TEST_PORT。");

        var root = new GameObject("ReconnectClient");
        try
        {
            var client = root.AddComponent<GameClientBootstrap>();
            client.ConfigureForTest("127.0.0.1", port, "reconnect-" + Guid.NewGuid().ToString("N").Substring(0, 12));
            yield return Until(() => client.SceneReady, "首次进场");
            string playerId = client.SceneState.LocalPlayerId;
            Assert.That(playerId, Is.Not.Empty);
            client.SendMove(Direction.Right);
            yield return Until(() => AtX(client, playerId, 1), "断开前移动");

            client.Disconnect();
            yield return Until(() => GameObject.Find("LocalPlayer") == null, "清除旧玩家画面");
            Assert.That(client.SceneReady, Is.False);
            Assert.That(client.SceneState.Players, Is.Empty);

            client.Reconnect();
            yield return Until(() => client.SceneReady, "重连进场");
            Assert.That(client.SceneState.LocalPlayerId, Is.EqualTo(playerId));
            Assert.That(AtX(client, playerId, 1), Is.True, "宽限期内恢复权威坐标");
            client.SendMove(Direction.Right);
            yield return Until(() => AtX(client, playerId, 2), "重连后移动");
        }
        finally
        {
            Object.Destroy(root);
        }
    }

    private static bool AtX(GameClientBootstrap client, string playerId, int x)
        => client.SceneState.Players.TryGetValue(playerId, out PlayerPositionSnapshot player) && player.X == x;

    private static IEnumerator Until(Func<bool> condition, string step)
    {
        float deadline = Time.realtimeSinceStartup + 5f;
        while (!condition() && Time.realtimeSinceStartup < deadline) yield return null;
        Assert.That(condition(), Is.True, step);
    }
}
