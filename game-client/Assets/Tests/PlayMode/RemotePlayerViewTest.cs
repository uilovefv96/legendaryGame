using Legendary.Protocol;
using NUnit.Framework;
using UnityEngine;

public sealed class RemotePlayerViewTest
{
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
