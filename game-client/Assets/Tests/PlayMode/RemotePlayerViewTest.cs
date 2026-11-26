using System.Collections;
using Legendary.Protocol;
using NUnit.Framework;
using UnityEngine;
using UnityEngine.TestTools;

public sealed class RemotePlayerViewTest
{
    [UnityTest]
    public IEnumerator MovesTowardNewSnapshotWithoutRestartingOnRepeatedRender()
    {
        var player = new GameObject("RemotePlayerViewTest");
        try
        {
            var view = player.AddComponent<RemotePlayerView>();
            var start = new Vector3(3f, 4f, 0f);
            var target = new Vector3(4f, 4f, 0f);
            view.Apply(new PlayerPositionSnapshot { PlayerId = "remote-1", X = 3, Y = 4 });
            var next = new PlayerPositionSnapshot { PlayerId = "remote-1", X = 4, Y = 4, LastInputSequence = 1 };

            view.Apply(next);
            Assert.That(player.transform.position, Is.EqualTo(start), "收到新位置时不能直接跳格");

            // 模拟启动器每帧传入 Store 中相同的最新坐标。
            double deadline = Time.realtimeSinceStartupAsDouble + 2;
            while (player.transform.position.x != target.x && Time.realtimeSinceStartupAsDouble < deadline)
            {
                view.Apply(next);
                yield return null;
            }
            Assert.That(player.transform.position, Is.EqualTo(target), "重复渲染不能让插值无法完成");
        }
        finally
        {
            Object.Destroy(player);
        }
    }

    [Test]
    public void AppliesSnapshotPositionToRemotePlayer()
    {
        GameObject playerObject = new GameObject("RemotePlayerViewTest");
        try
        {
            RemotePlayerView view = playerObject.AddComponent<RemotePlayerView>();
            view.Apply(new PlayerPositionSnapshot { PlayerId = "remote-1", X = 3, Y = 4 });
            Assert.That(playerObject.transform.position, Is.EqualTo(new Vector3(3f, 4f, 0f)));
        }
        finally
        {
            Object.DestroyImmediate(playerObject);
        }
    }
}
