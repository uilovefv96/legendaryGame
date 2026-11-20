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
        yield return SceneManager.LoadSceneAsync("Assets/Scenes/Main.unity");
        GameClientBootstrap bootstrap = Object.FindFirstObjectByType<GameClientBootstrap>();
        Assert.That(bootstrap, Is.Not.Null);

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

        bootstrap.SendMove(Legendary.Protocol.Direction.Right);
        deadline = Time.realtimeSinceStartup + 8f;
        while (localPlayer.transform.position.x < 1f && Time.realtimeSinceStartup < deadline)
        {
            yield return null;
        }

        Assert.That(localPlayer.transform.position, Is.EqualTo(new Vector3(1f, 0f, 0f)));
    }
}
