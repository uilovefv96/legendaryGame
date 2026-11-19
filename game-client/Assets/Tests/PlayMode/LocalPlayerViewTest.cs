using Legendary.Protocol;
using NUnit.Framework;
using UnityEngine;

public sealed class LocalPlayerViewTest
{
    [Test]
    public void AppliesAuthoritativePositionToTransform()
    {
        GameObject playerObject = new GameObject("LocalPlayerViewTest");
        try
        {
            LocalPlayerView view = playerObject.AddComponent<LocalPlayerView>();
            view.Apply(new PlayerPositionSnapshot { PlayerId = "player-1", X = 12, Y = 7 });

            Assert.That(playerObject.transform.position, Is.EqualTo(new Vector3(12f, 7f, 0f)));
        }
        finally
        {
            Object.DestroyImmediate(playerObject);
        }
    }
}
