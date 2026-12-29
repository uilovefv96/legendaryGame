using System.IO;
using System.Linq;
using EngineCore;
using UnityEditor;
using UnityEditor.AddressableAssets;
using UnityEditor.AddressableAssets.Settings;
using UnityEditor.AddressableAssets.Settings.GroupSchemas;
using UnityEngine;
using WuxiaGame.City;

namespace WuxiaGame.Editor
{
    static class CityBundles
    {
        const string Root="Assets/WuxiaGame/Art/Local/";
        static void Texture(string path)
        {
            var importer=(TextureImporter)AssetImporter.GetAtPath(path);
            string name=Path.GetFileNameWithoutExtension(path);
            bool region=name.EndsWith("_RegionMask");
            bool alpha=region||name.Contains("Normal")||name.Contains("Metallic")||name.StartsWith("normal");
            bool albedo=name.EndsWith("_Albedo"),rough=name.StartsWith("roughness");
            // 只覆盖浏览器导入档，桌面继续使用母版导入设置。
            importer.SetPlatformTextureSettings(new TextureImporterPlatformSettings {
                name="WebGL",overridden=true,maxTextureSize=albedo||name=="roads"?1024:rough||region?256:512,
                format=alpha?TextureImporterFormat.DXT5Crunched:TextureImporterFormat.DXT1Crunched,
                crunchedCompression=true,compressionQuality=albedo?75:rough?65:alpha?72:68
            });
            if(AssetDatabase.WriteImportSettingsIfDirty(path)) AssetDatabase.ImportAsset(path);
        }

        public static void Configure(bool web)
        {
            // WebGL 使用单独导入副本；桌面同步会从资产库恢复原始 .meta。
            if(web) foreach(string file in Directory.GetFiles(Root+"Combat","*.fbx"))
            {
                string path=file.Replace('\\','/');
                var importer=(ModelImporter)AssetImporter.GetAtPath(path);
                if(Path.GetFileName(file).StartsWith("anim_"))
                {
                    importer.animationCompression=ModelImporterAnimationCompression.Optimal;
                    importer.animationPositionError=importer.animationRotationError=importer.animationScaleError=.5f;
                }
                else
                {
                    importer.meshCompression=ModelImporterMeshCompression.Medium;
                    importer.importBlendShapes=false;
                    importer.importAnimation=false;
                }
                if(AssetDatabase.WriteImportSettingsIfDirty(path)) AssetDatabase.ImportAsset(path);
            }
            var settings=AddressableAssetSettingsDefaultObject.GetSettings(true);
            settings.BuildAddressablesWithPlayerBuild=AddressableAssetSettings.PlayerBuildOption.DoNotBuildWithPlayer;
            var profiles=settings.profileSettings;
            string Profile(string name)=>string.IsNullOrEmpty(profiles.GetProfileId(name))?profiles.AddProfile(name,settings.activeProfileId):profiles.GetProfileId(name);
            string pc=Profile("PC_Local"),browser=Profile("WebGL_Remote");
            settings.activeProfileId=web?browser:pc;
            profiles.SetValue(browser,"Remote.BuildPath","ServerData/WebGL");
            profiles.SetValue(browser,"Remote.LoadPath","{UnityEngine.Application.streamingAssetsPath}/../ServerData/WebGL");
            AddressableAssetGroup Group(string name,bool separate=false)
            {
                var group=settings.FindGroup(name)??settings.CreateGroup(name,false,false,false,null,typeof(BundledAssetGroupSchema),typeof(ContentUpdateGroupSchema));
                var schema=group.GetSchema<BundledAssetGroupSchema>();
                bool remoteOnly = separate || name=="Remote_Qingxi" || name.StartsWith("Remote_World_M1K_");
                string prefix=web&&remoteOnly?"Remote.":"Local.";
                schema.BuildPath.SetVariableByName(settings,prefix+"BuildPath");
                schema.LoadPath.SetVariableByName(settings,prefix+"LoadPath");
                schema.BundleMode=separate?BundledAssetGroupSchema.BundlePackingMode.PackSeparately:BundledAssetGroupSchema.BundlePackingMode.PackTogether;
                schema.Compression=web&&!remoteOnly?BundledAssetGroupSchema.BundleCompressionMode.Uncompressed:BundledAssetGroupSchema.BundleCompressionMode.LZ4;
                schema.IncludeInBuild=!web||name!="PC_Studio_Only";
                schema.Timeout=20; schema.RetryCount=1;
                EditorUtility.SetDirty(schema);
                foreach(var old in group.entries.ToArray()) settings.RemoveAssetEntry(old.guid);
                return group;
            }
            void Add(AddressableAssetGroup group,string file,string address)
            {
                string guid=AssetDatabase.AssetPathToGUID(Root+file);
                if(string.IsNullOrEmpty(guid)) throw new FileNotFoundException(file);
                settings.CreateOrMoveEntry(guid,group).address=address;
            }
            QingxiTerrainGenerator.Bake();
            WorldM1KGreyboxBuilder.EnsureScene();
            WorldM1KGreyboxBuilder.PrepareLocalStitchArt(web);
            var m1kGroup=Group("Remote_World_M1K_Greybox");
            settings.CreateOrMoveEntry(AssetDatabase.AssetPathToGUID(WorldM1KGreyboxBuilder.ScenePath),m1kGroup).address="scene/world_m1k_greybox";
            var m1kStitchGroup=Group("Remote_World_M1K_Stitch");
            settings.CreateOrMoveEntry(AssetDatabase.AssetPathToGUID(WorldM1KGreyboxBuilder.ArtBundlePath),m1kStitchGroup).address="m1k/stitch_art";
            var q=Group("Remote_Qingxi");
            settings.CreateOrMoveEntry(AssetDatabase.AssetPathToGUID("Assets/WuxiaGame/Scenes/QingxiFerry.unity"),q).address="scene/qingxi";
            foreach(var file in Directory.GetFiles(Root+"Qingxi"))
            {
                if(file.EndsWith(".meta") || file.EndsWith(".terrainlayer") || (web && file.EndsWith("QingxiDecal.mat"))) continue;
                Add(q,"Qingxi/"+Path.GetFileName(file),"qx/"+Path.GetFileNameWithoutExtension(file));
            }
            var core=Group("Bootstrap_Core"); var hero=Group("Bootstrap_Hero_Default");
            var heroes=Group("Remote_Heroes",true); var outer=Group("Remote_City_Outer",true);
            var studio=Group("PC_Studio_Only");
            Add(core,"world.json","city/world"); Add(core,"City/city.json","city/meta");
            var map=JsonUtility.FromJson<Atlas>(File.ReadAllText(Root+"City/city.json"));
            var first=map.areas.Single(a=>a.code=="A03").instances.Select(i=>i.key).ToHashSet();
            foreach(var key in map.areas.SelectMany(a=>a.instances).Select(i=>i.key).Distinct())
                Add(first.Contains(key)?core:outer,"City/"+key+".bytes","city/mesh/"+key);
            foreach(var path in Directory.GetFiles(Root+"City","*.png"))
            {
                Texture(path.Replace('\\','/'));
                Add(core,"City/"+Path.GetFileName(path),"city/tex/"+Path.GetFileNameWithoutExtension(path));
            }
            foreach(var path in Directory.GetFiles(Root+"Combat","*.png")) Texture(path.Replace('\\','/'));
            Add(hero,"Combat/moves.json","combat/moves"); Add(hero,"Combat/Shared.controller","combat/controller");
            var set=JsonUtility.FromJson<CombatSet>(File.ReadAllText(Root+"Combat/moves.json"));
            foreach(string id in set.actors) Add(id==set.actors[0]?hero:heroes,"Combat/"+id+".fbx","combat/actor/"+id);
            foreach(string file in new[]{"street.png","clear.png","male.fbx","female.fbx","maleSilk.mat","femaleSilk.mat"})
                Add(studio,file,"studio/"+Path.GetFileNameWithoutExtension(file));
            EditorUtility.SetDirty(settings);
            AssetDatabase.SaveAssets();
        }
    }
}
