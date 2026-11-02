using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using UnityEngine;

namespace LilithMod;

// Companion owns GPU/network work. Unity only reads atomic local job records and finished PNGs.
internal sealed class MacArtworkBridge
{
    private float _nextPoll;
    private readonly HashSet<string> _shown = new();
    private readonly HashSet<string> _announced = new();
    private int _errors;
    internal MacArtworkBridge()
    {
        // Keep startup quiet: history is available in the gallery and chat,
        // but completed/failed jobs from a previous run must not reopen either window.
        string root = Path.Combine(ModPaths.DataRoot, "artwork");
        if (!Directory.Exists(root)) return;
        try
        {
            foreach (string file in Directory.GetFiles(root, "*.json"))
            {
                string id = Path.GetFileNameWithoutExtension(file);
                if (!Guid.TryParse(id, out _)) continue;
                try
                {
                    using var record = JsonDocument.Parse(File.ReadAllText(file));
                    string status = Text(record.RootElement, "status");
                    if (status == "completed" || status == "failed") _shown.Add(id);
                }
                catch (Exception) { /* One old or incomplete record cannot break startup. */ }
            }
        }
        catch (Exception) { /* The directory may be replaced during startup. */ }
    }
    internal void Tick(UnityChatView? view, Action showChat, Action<string> announce,
        Action<string, string> deliverSticker)
    {
        if (view is null || Time.unscaledTime < _nextPoll) return;
        _nextPoll = Time.unscaledTime + 2f;
        string root = Path.Combine(ModPaths.DataRoot, "artwork");
        if (!Directory.Exists(root)) return;
        try
        {
            string stateName = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes("desktop-pet"))).ToLowerInvariant();
            string statePath = Path.Combine(root, "chat-state", stateName + ".json");
            string epoch = "";
            if (File.Exists(statePath))
            {
                using var state = JsonDocument.Parse(File.ReadAllText(statePath));
                epoch = Text(state.RootElement, "epoch");
            }
            string[] files = Directory.GetFiles(root, "*.json")
                .Where(f => Guid.TryParse(Path.GetFileNameWithoutExtension(f), out _))
                .OrderBy(File.GetLastWriteTimeUtc).ToArray();
            var jobs = new List<JsonElement>();
            foreach (string file in files)
            {
                try { using var record = JsonDocument.Parse(File.ReadAllText(file)); if (record.RootElement.ValueKind == JsonValueKind.Object) jobs.Add(record.RootElement.Clone()); }
                catch (Exception) { /* One unrelated/incomplete record must not block desktop delivery. */ }
            }
            foreach (var item in jobs)
            {
                if (Text(item, "delivery") != "chat_sticker" || Text(item, "session_id") != "desktop-pet"
                    || epoch.Length == 0 || Text(item, "chat_epoch") != epoch) continue;
                string stickerId = Text(item, "id");
                if (!Guid.TryParse(stickerId, out _) || _shown.Contains(stickerId)) continue;
                string phase = Text(item, "status");
                if (phase == "failed")
                {
                    _shown.Add(stickerId);
                    announce("这次表情包没有画好，我们可以继续聊。");
                }
                else if (phase == "completed" && ArtworkAssetLocator.TryResolve(root, stickerId, item, out _))
                {
                    deliverSticker(stickerId, Text(item, "caption"));
                    _shown.Add(stickerId);
                    LilithModPlugin.PluginLog.LogInfo($"LILITH_MAC_CHAT_STICKER: id={stickerId}; turn={item.GetProperty("chat_turn")}");
                }
            }
            // Manual artwork and ordinary illustrations retain the separate gallery preview.
            var job = jobs.LastOrDefault(ArtworkAssetLocator.IsDesktopPreview);
            if (job.ValueKind != JsonValueKind.Object) return;
            string id = Text(job, "id");
            if (!Guid.TryParse(id, out _) || _shown.Contains(id)) return;
            string status = Text(job, "status");
            if (status == "queued" || status == "planning" || status == "rendering" || status == "reviewing" || status == "revising")
            {
                if (_announced.Add(id)) announce("莉莉丝正在本机绘制，完成后会在这里展示。");
                return;
            }
            if (status == "failed")
            {
                _shown.Add(id);
                announce("这次绘图没有完成。可以在小画室查看原因或重新绘制。");
                return;
            }
            if (status != "completed" || !ArtworkAssetLocator.TryResolve(root, id, job, out string image)) return;
            showChat();
            view.ShowArtwork(File.ReadAllBytes(image), Text(job, "caption"), Text(job, "kind") == "sticker");
            _shown.Add(id);
            announce(Text(job, "kind") == "sticker" ? "表情包画好了，可以在小画室保存带字图片。" : "画好了，可以在小画室查看和保存。");
            LilithModPlugin.PluginLog.LogInfo($"LILITH_MAC_ART_DISPLAYED: id={id}; kind={Text(job, "kind")}");
        }
        catch (Exception e)
        {
            if (_errors++ < 3) LilithModPlugin.PluginLog.LogWarning($"Artwork preview unavailable: {e.GetType().Name}");
        }
    }
    private static string Text(JsonElement value, string key) => value.TryGetProperty(key, out var property)
        && property.ValueKind == JsonValueKind.String ? property.GetString() ?? "" : "";
}
