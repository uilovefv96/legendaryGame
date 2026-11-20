using System;
using System.Collections;
using Legendary.Client.App;
using Legendary.Protocol;
using NUnit.Framework;
using UnityEngine;
using UnityEngine.TestTools;
using Object = UnityEngine.Object;

public sealed class UnityTwoClientSmokeTest
{
    [UnityTest]
    public IEnumerator SecondClientAppearsAndMovesRemotely()
    {
        int port = UnityTcpTestSettings.RequirePort();
        yield return UnityTcpTestSettings.LoadMain(port);
        GameClientBootstrap first = Object.FindFirstObjectByType<GameClientBootstrap>();
        Assert.That(first, Is.Not.Null);

        GameObject secondObject = new GameObject("SecondClient");
        GameClientBootstrap second = secondObject.AddComponent<GameClientBootstrap>();
        UnityTcpTestSettings.Configure(second, port);
        try
        {
            yield return Until(() => first.SceneReady && second.SceneReady, "两名玩家进场");
            string firstId = first.SceneState.LocalPlayerId;
            string secondId = second.SceneState.LocalPlayerId;
            Assert.That(secondId, Is.Not.EqualTo(firstId));
            yield return Until(() => Remote(firstId) != null && Remote(secondId) != null, "双方都看到对方");
            GameObject remoteFirst = Remote(firstId);
            GameObject remoteSecond = Remote(secondId);

            first.SendMove(Direction.Right);
            yield return Until(() => remoteFirst.transform.position.x == 1f, "第二端看到第一端右移");
            second.SendMove(Direction.Up);
            yield return Until(() => remoteSecond.transform.position.y == 1f, "第一端看到第二端上移");

            second.Disconnect();
            // 观察方必须收到离场事件；断开方清空自己的 ID 不等于对方已经离场。
            yield return Until(() => remoteSecond == null && !first.SceneState.Players.ContainsKey(secondId),
                "宽限期结束后第一端移除第二端", 15f);
        }
        finally
        {
            first.Disconnect();
            Object.Destroy(secondObject);
        }
    }

    private static GameObject Remote(string playerId) => GameObject.Find("RemotePlayer-" + playerId);

    private static IEnumerator Until(Func<bool> condition, string step, float timeout = 8f)
    {
        float deadline = Time.realtimeSinceStartup + timeout;
        while (!condition() && Time.realtimeSinceStartup < deadline) yield return null;
        Assert.That(condition(), Is.True, step);
    }
}
