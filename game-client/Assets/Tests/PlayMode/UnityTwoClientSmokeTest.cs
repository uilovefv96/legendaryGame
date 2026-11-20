using System.Collections;
using Legendary.Client.App;
using NUnit.Framework;
using UnityEngine;
using UnityEngine.SceneManagement;
using UnityEngine.TestTools;

public sealed class UnityTwoClientSmokeTest
{
    [UnityTest]
    public IEnumerator SecondClientAppearsAndMovesRemotely()
    {
        yield return SceneManager.LoadSceneAsync("Assets/Scenes/Main.unity");
        GameClientBootstrap first = Object.FindFirstObjectByType<GameClientBootstrap>();
        Assert.That(first, Is.Not.Null);

        GameObject secondObject = new GameObject("SecondClient");
        GameClientBootstrap second = secondObject.AddComponent<GameClientBootstrap>();
        second.enabled = false;
        second.ConfigureForTest("127.0.0.1", 19000, "unity-002");
        second.enabled = true;

        float deadline = Time.realtimeSinceStartup + 10f;
        while ((!first.SceneReady || !second.SceneReady || GameObject.Find("RemotePlayer-" + second.SceneState.LocalPlayerId) == null)
            && Time.realtimeSinceStartup < deadline)
        {
            yield return null;
        }

        Assert.That(first.SceneReady, Is.True);
        Assert.That(second.SceneReady, Is.True);
        GameObject remoteSecondOnFirst = GameObject.Find("RemotePlayer-" + second.SceneState.LocalPlayerId);
        GameObject remoteFirstOnSecond = GameObject.Find("RemotePlayer-" + first.SceneState.LocalPlayerId);
        Assert.That(remoteSecondOnFirst, Is.Not.Null);
        Assert.That(remoteFirstOnSecond, Is.Not.Null);

        first.SendMove(Legendary.Protocol.Direction.Right);
        yield return new WaitForSeconds(0.3f);
        first.SendMove(Legendary.Protocol.Direction.Right);
        deadline = Time.realtimeSinceStartup + 8f;
        while (remoteFirstOnSecond.transform.position.x < 1f && Time.realtimeSinceStartup < deadline)
        {
            yield return null;
        }
        Assert.That(remoteFirstOnSecond.transform.position.x, Is.EqualTo(1f));

        Object.Destroy(secondObject);

        deadline = Time.realtimeSinceStartup + 12f;
        while (GameObject.Find("RemotePlayer-" + second.SceneState.LocalPlayerId) != null
            && Time.realtimeSinceStartup < deadline)
        {
            yield return null;
        }
        Assert.That(GameObject.Find("RemotePlayer-" + second.SceneState.LocalPlayerId), Is.Null);
    }
}
