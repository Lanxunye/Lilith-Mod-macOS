using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using LilithMod;

var root = Path.Combine(Path.GetTempPath(), "lilith-art-bridge-" + Guid.NewGuid());
Directory.CreateDirectory(root); ModPaths.DataRoot = root;
var art = Path.Combine(root, "artwork"); Directory.CreateDirectory(art);
byte[] png = Convert.FromBase64String("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLttAAAAABJRU5ErkJggg==");
void Check(bool ok, string message) { if (!ok) throw new Exception(message); }
void Job(string id, string source, string status, string asset, int attempt = 1, string delivery = "", string epoch = "", string session = "desktop-pet", int order = 0)
{
    string file = Path.Combine(art, id + ".json");
    File.WriteAllText(file, JsonSerializer.Serialize(new { id, source, status, asset_file = asset, render_attempt = attempt, delivery, chat_epoch = epoch, session_id = session, kind = delivery.Length > 0 ? "sticker" : "illustration", caption = "", chat_turn = 3 }));
    File.SetLastWriteTimeUtc(file, DateTime.UtcNow.AddMinutes(order));
}
try
{
    string previous = Guid.NewGuid().ToString();
    File.WriteAllBytes(Path.Combine(art, previous + ".png"), png);
    Job(previous, "manual", "completed", previous + ".png", order: -2);
    var bridge = new MacArtworkBridge(); var view = new UnityChatView(); var notices = new List<string>(); var stickers = new List<string>(); int opened = 0;
    void Tick() { UnityEngine.Time.unscaledTime += 3; bridge.Tick(view, () => opened++, notices.Add, (s, _) => stickers.Add(s)); }
    Tick(); Check(view.Shown.Count == 0 && opened == 0 && notices.Count == 0, "old completed artwork cannot open chat/studio at startup");
    string pendingAtStartup = Guid.NewGuid().ToString(); Job(pendingAtStartup, "manual", "rendering", "", order: -1);
    var pendingBridge = new MacArtworkBridge();
    File.WriteAllBytes(Path.Combine(art, pendingAtStartup + ".png"), png); Job(pendingAtStartup, "manual", "completed", pendingAtStartup + ".png", order: 1);
    UnityEngine.Time.unscaledTime += 3;
    pendingBridge.Tick(view, () => opened++, notices.Add, (s, _) => stickers.Add(s));
    Check(view.Shown.Count == 1 && opened == 1, "drawing pending at startup still appears when it finishes");
    File.Delete(Path.Combine(art, pendingAtStartup + ".json"));
    view.Shown.Clear(); notices.Clear(); opened = 0;
    string id = Guid.NewGuid().ToString(), asset = id + "-attempt-1.png";
    File.WriteAllBytes(Path.Combine(art, asset), png); Job(id, "autonomous", "completed", asset);
    Check(ArtworkAssetLocator.TryResolve(art, id, out var selected) && selected.EndsWith(asset), "current generated filename");
    string qq = Guid.NewGuid().ToString(); Job(qq, "qq_group", "completed", qq + "-attempt-1.png", session: "qq-group:fixture", order: 2);
    using (var ownerPrivate = JsonDocument.Parse("{\"session_id\":\"desktop-pet\",\"source\":\"qq_private\"}"))
        Check(ArtworkAssetLocator.IsDesktopPreview(ownerPrivate.RootElement), "bound-owner private artwork keeps its existing desktop mirror");
    File.WriteAllText(Path.Combine(art, Guid.NewGuid() + ".json"), "{broken record");
    Tick(); Check(view.Shown.Count == 1 && opened == 1 && view.Shown[0].SequenceEqual(png), "desktop completes despite newer QQ/corrupt records");
    Tick(); Check(view.Shown.Count == 1, "completion delivered once");
    string repair = Guid.NewGuid().ToString();
    File.WriteAllBytes(Path.Combine(art, repair + "-attempt-1.png"), png);
    Job(repair, "manual", "reviewing", repair + "-attempt-1.png", order: 3); Tick();
    Check(view.Shown.Count == 1, "unreviewed image stays hidden");
    File.WriteAllBytes(Path.Combine(art, repair + "-attempt-2.png"), png);
    Job(repair, "manual", "completed", repair + "-attempt-2.png", attempt: 2, order: 3); Tick();
    Check(view.Shown.Count == 2 && ArtworkAssetLocator.TryResolve(art, repair, out selected) && selected.EndsWith("-attempt-2.png"), "selected repair attempt displays");
    Job(repair, "manual", "completed", repair + "-attempt-1.png", attempt: 2, order: 3);
    Check(!ArtworkAssetLocator.TryResolve(art, repair, out _), "stale rejected first attempt blocked");
    Job(repair, "manual", "completed", "../outside.png", order: 3); Check(!ArtworkAssetLocator.TryResolve(art, repair, out _), "path traversal rejected");
    string epoch = "test-epoch", stateName = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes("desktop-pet"))).ToLowerInvariant();
    Directory.CreateDirectory(Path.Combine(art, "chat-state")); File.WriteAllText(Path.Combine(art, "chat-state", stateName + ".json"), JsonSerializer.Serialize(new { epoch }));
    string sticker = Guid.NewGuid().ToString(); File.WriteAllBytes(Path.Combine(art, sticker + "-attempt-2.png"), png);
    Job(sticker, "autonomous", "completed", sticker + "-attempt-2.png", 2, "chat_sticker", epoch, order: 4); Tick(); Tick();
    Check(stickers.SequenceEqual(new[] { sticker }), "chat sticker uses current asset and delivers once");
    string old = Guid.NewGuid().ToString(); File.WriteAllBytes(Path.Combine(art, old + ".png"), png); Job(old, "manual", "completed", old + ".png", order: 5);
    Check(ArtworkAssetLocator.TryResolve(art, old, out _), "legacy filename remains supported");
    File.WriteAllBytes(Path.Combine(art, old + ".png"), new byte[24]); Check(!ArtworkAssetLocator.TryResolve(art, old, out _), "invalid PNG blocked");
    string link = Guid.NewGuid().ToString(); File.CreateSymbolicLink(Path.Combine(art, link + ".png"), Path.Combine(art, asset)); Job(link, "manual", "completed", link + ".png");
    Check(!ArtworkAssetLocator.TryResolve(art, link, out _), "symlink blocked");
    Console.WriteLine("artwork-bridge: generated/repair/legacy assets, desktop vs QQ selection, corrupt records, review gate, sticker delivery, dedup and path/PNG/symlink guards passed");
}
finally { Directory.Delete(root, true); }

namespace UnityEngine { public static class Time { public static float unscaledTime; } }
namespace LilithMod
{
    internal static class ModPaths { internal static string DataRoot = ""; }
    internal sealed class UnityChatView { internal readonly List<byte[]> Shown = new(); internal void ShowArtwork(byte[] bytes, string caption, bool sticker) => Shown.Add(bytes); }
    internal static class LilithModPlugin { internal static readonly Log PluginLog = new(); internal sealed class Log { internal void LogInfo(string text) { } internal void LogWarning(string text) { } } }
}
