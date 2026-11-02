using System;
using System.Buffers.Binary;
using System.IO;
using System.Text.Json;

namespace LilithMod;

// Resolve only the producer's completed asset, including the selected repair
// attempt. Never guess an old filename or display an unreviewed intermediate.
internal static class ArtworkAssetLocator
{
    internal static bool TryResolve(string root, string id, out string file)
    {
        file = "";
        if (!Guid.TryParseExact(id, "D", out _)) return false;
        try
        {
            using var record = JsonDocument.Parse(File.ReadAllText(Path.Combine(root, id + ".json")));
            return TryResolve(root, id, record.RootElement, out file);
        }
        catch (Exception) { return false; }
    }

    internal static bool TryResolve(string root, string id, JsonElement job, out string file)
    {
        file = "";
        if (!Guid.TryParseExact(id, "D", out _) || Text(job, "id") != id || Text(job, "status") != "completed") return false;
        string asset = Text(job, "asset_file");
        bool legacy = asset == id + ".png";
        bool selectedAttempt = job.TryGetProperty("render_attempt", out var attempt) && attempt.ValueKind == JsonValueKind.Number && attempt.TryGetInt32(out int n)
            && n >= 1 && n <= 2 && asset == id + "-attempt-" + n + ".png";
        if (!legacy && !selectedAttempt) return false;
        try
        {
            string candidate = Path.Combine(root, asset);
            var info = new FileInfo(candidate);
            if (!info.Exists || info.LinkTarget is not null || info.Length < 24 || info.Length > 32 * 1024 * 1024) return false;
            using var stream = File.OpenRead(candidate);
            byte[] header = new byte[24];
            int read = 0;
            while (read < header.Length)
            {
                int count = stream.Read(header, read, header.Length - read);
                if (count == 0) return false;
                read += count;
            }
            byte[] signature = { 137, 80, 78, 71, 13, 10, 26, 10 };
            for (int i = 0; i < signature.Length; i++) if (header[i] != signature[i]) return false;
            if (header[12] != 'I' || header[13] != 'H' || header[14] != 'D' || header[15] != 'R') return false;
            uint width = BinaryPrimitives.ReadUInt32BigEndian(header.AsSpan(16, 4));
            uint height = BinaryPrimitives.ReadUInt32BigEndian(header.AsSpan(20, 4));
            if (width == 0 || height == 0 || width > 4096 || height > 4096) return false;
            file = candidate;
            return true;
        }
        catch (Exception) { return false; }
    }

    internal static bool IsDesktopPreview(JsonElement job) => Text(job, "session_id") == "desktop-pet"
        && Text(job, "delivery") != "chat_sticker";

    private static string Text(JsonElement value, string key) => value.ValueKind == JsonValueKind.Object
        && value.TryGetProperty(key, out var property) && property.ValueKind == JsonValueKind.String ? property.GetString() ?? "" : "";
}
