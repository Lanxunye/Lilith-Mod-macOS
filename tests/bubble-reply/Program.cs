using System.Globalization;
using LilithMod;
void Check(bool ok, string message) { if (!ok) throw new Exception(message); }
foreach (var (text, locale) in new[] {
 (string.Concat(Enumerable.Repeat("这是头顶气泡的长回复，换页时仍要保留所有内容。", 25)), "zh-CN"),
 (string.Concat(Enumerable.Repeat("Lilith reads quietly beside the window, with a book and a cup of tea. ", 20)), "en"),
 (string.Concat(Enumerable.Repeat("リリスは窓辺で本を読みながら、ゆっくり話しています。", 20)), "ja"),
 ("A👩🏽‍🎨e\u0301" + string.Concat(Enumerable.Repeat("😀你好", 80)), "zh-CN"),
 ("\n\n\n" + string.Concat(Enumerable.Repeat("一行\n\n\n\n", 20)), "zh-CN") })
{
 var pages = BubbleReplyPager.Plan(text, locale, 6500);
 Check(pages.Count > 1, "long text must paginate");
 var bodies = new List<string>();
 for (int i = 0; i < pages.Count; i++)
 {
  string value = pages[i].Text;
  Check(value.EndsWith("\n(" + (i + 1) + "/" + pages.Count + ")"), "readable page count");
  string body = value[..value.LastIndexOf('\n')]; bodies.Add(body);
  Check(body.Split('\n').Length <= BubbleReplyPager.ContentLines, "bounded native bubble height");
  Check(pages[i].DurationMs is >= 4000 and <= 18000, "bounded readable time per page");
  Check(!body.Any(c => char.IsSurrogate(c)) || !char.IsHighSurrogate(body[^1]), "never split an emoji surrogate");
 }
 string Compact(string value) => string.Concat(value.Where(c => !char.IsWhiteSpace(c)));
 Check(Compact(string.Join("\n", bodies)) == Compact(DialogueTextFormatter.WrapForLocale(text, locale)), "entire message survives pagination");
}
Check(BubbleReplyPager.Plan("晚安。", "zh-CN", 6500).Single().Text == "晚安。", "short replies unchanged");
Check(BubbleReplyPager.Plan("<size=999>晚安</size>", "zh-CN", 6500).All(p => !p.Text.Contains('<')), "TMP markup stays literal");
Check(BubbleReplyPager.Plan(" \r\n ", "zh-CN", 6500).Count == 0, "empty input has no pages");
Check(BubbleReplyPager.FallbackHeight("第一行\n第二行\n第三行\n(1/2)") > 112f, "fallback grows with multiline text");
var pager = new BubbleReplyPager();pager.Begin(new string('长', 180), "zh-CN", "happy", 6500, 10);
var first = pager.Take(10)!;Check(pager.HasPending && pager.Emotion == "happy", "remaining pages and emotion retained");
Check(pager.Take(10.1) is null, "no early advance");
Check(pager.Take(10 + first.DurationMs / 1000.0) is null, "allow native fade to finish");
Check(pager.Take(1000) is not null && pager.Take(1000) is null, "resume only one overdue page");
pager.Clear();Check(!pager.HasPending && pager.Take(2000) is null, "new input cancels old pages");
pager.Begin("新的短回复", "zh-CN", "neutral", 6500, 20);Check(pager.Take(20)!.Text == "新的短回复" && !pager.HasPending, "new reply replaces pending message");
pager.Begin("第一条回复", "zh-CN", "happy", 6500, 30);pager.Take(30);
pager.Append("后续分段", "zh-CN", "sad", 6500, 31);
Check(pager.Take(31) is null, "continuation must not interrupt the current page");
var continued = pager.Take(40);Check(continued?.Text == "后续分段" && pager.Emotion == "sad", "continuation is shown later with its own emotion");
Console.WriteLine("bubble-reply: complete multilingual pagination, emoji, literal markup, bounded height/time, fade spacing, delayed frames and cancellation passed");
