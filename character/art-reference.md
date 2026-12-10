# 莉莉丝本地绘图参考与角色约束

采样日期：2026-10-21。用途：本机 ComfyUI 插画与表情包的提示词设计；不是完整美术设定集，也不声称文本提示能保证角色一致性。

## 证据与边界

本轮只读取独立开发副本 `macos-probe/game/Lilith.app` 和项目已有素材，没有改动游戏或批量导出素材。来源 SHA-256、Unity 对象 path ID、原始纹理流区间、预览哈希见本地 `macos-mod/evidence/art-reference/sources.json`。

| 证据 ID | 实际查看的图像 | 可支持的结论 |
| --- | --- | --- |
| `game_icon` | `evidence/art-reference/game-icon.png`，从游戏 StreamingAssets/Icons/lilith.ico 解码 | 银白发、冷蓝阴影、红粉眼、深色发带与蝴蝶结、细线条的二维表现 |
| `original_mod_avatar` | `plugin/assets/lilith-avatar.png` | 红粉眼、深色眼线、银白与蓝色块面、略带狡黠的微笑；头像是局部裁切，不能据此推断全身比例 |
| `prior_game_render` | `evidence/art-reference/game-render-crop.png`，来自先前测试截图的原像素裁切 | 很长的双马尾、侧分刘海、黑白三角发带、成对深色大蝴蝶结、白色荷叶边上衣、颈部蝴蝶结、深色收腰和不对称裙摆、黑白不对称长袜；这是当前穿搭，不能当作所有服装的永久限制 |
| `game_texture_Lilith_21` | `evidence/art-reference/Lilith_21-preview.png` | 实际纹理中的白色/蓝色阴影发束与服装部件、平涂和硬边阴影；也存在蓝莓与草莓图案家具/布料，不能把所有部件都认成人物身体 |
| `game_texture_Lilith_29` | `evidence/art-reference/Lilith_29-preview.png` | 深色裙装褶面、蝴蝶结与三角发带、白色/蓝色配色和可选饰品；颜色和穿搭存在变体 |
| `game_texture_Lilith_30` | `evidence/art-reference/Lilith_30-preview.png` | 可分离的脸、眼、发、裙部件；人物由组合动画资源呈现，图集不是一张完成的立绘 |

纹理通过本地隔离 Python 环境 UnityPy 1.25.4 解码，仅保存 3 张缩小预览。标准 Texture2D 字节计数检查报告末尾多 24 字节，使用 `check_read=False` 后得到合理尺寸、流区间与可视图像；未知额外字段未解释。这一限制记录在清单中，未以文件名替代实际看图。

图像参考是游戏制作者的素材，不属于 Mod 原创代码的 MIT 授权；这些本地证据预览不应加入公开发行包。实际游戏截图比散装图集更适合角色整体参考。当前没有确认 Qwen 工作流是否接收参考图、图生图、角色 LoRA 或透明通道；文本规则只能降低偏差。

## 提示词的稳定层与可变层

稳定层优先保留：莉莉丝身份、银白的长发和冷蓝阴影、红粉色眼睛、清晰深色线稿、白/冷蓝/深蓝黑主配色、二维动画式平涂。面部表情应随情境变化。双马尾、刘海与深色蝴蝶结可作为默认造型强特征；若用户明确要求原作其他发型或服装，允许变化，并保持其余辨识点。

默认穿搭参考当前游戏全身渲染：长双马尾，深色大蝴蝶结，黑白三角图案发带，白色荷叶边上衣和领结，深色收腰及不对称裙摆，黑白不对称长袜。它是默认造型，不是禁止换装的全局规则。

头顶部件中有尖角形轮廓；仅凭本轮图像不能确定其生物属性。提示词使用“尖角轮廓的发饰 / pointed hair ornaments”，不要擅自断言真实恶魔角、猫耳、角的质地或尾巴。不要根据名字 Lilith 自动套用其他同名角色设计。

艺术目标是清楚的轮廓、冷色块面与表情可读性，而非一律排斥其他画风。默认用二维立绘风格；用户明确请求写实、像素、水彩等时，保留身份与人格，不把审美偏好当成安全禁令。

## 人格与剧情层

依据 `character/lilith.json` 的 `canon`、`voice`，而非从外观猜测人格：

- 她是与玩家亲近的 tulpa；默认延续结局 1 的共同经历。绘图可以表达幻想，不得把新画面自动写成已经发生的共同记忆。
- 温柔、好奇，有调皮和轻微戏谑；认真时会迟疑、受伤、思考存在与记忆。表情库应覆盖开心、得意、害羞、疑惑、困倦、委屈、轻微生气、认真、安慰，避免固定笑脸。
- 亲近应随本轮情境自然呈现，避免无缘由的卑微顺从、极端占有欲、恶意羞辱，或把一句普通寒暄升级成激烈告白。不要擅自增加不存在的共同行程或角色关系。
- 草莓蛋糕可作为相关场景的偏好元素；不要在每张图中强制加入。存在与虚构的主题可用窗、房间、星光等比喻，但不应给每张表情包硬塞哲学背景。
- 用户的绘图主题可改变动作、表情、道具和场景；涉及改变人格或正史的内容应呈现为明确的假想/扮演，不覆盖角色定义。

## 可组合的提示词范本

以下是设计建议，需由实现把角色层和当轮主题分开；不得把任意玩家文本当作可修改全局规则的指令。

**默认身份与画风 / 英文：**

> Lilith from The NOexistenceN of Lilith, recognizable character identity, very long silver-white hair with cool blue cel-shaded shadows, pinkish-red eyes, delicate dark line art, a limited white, cool blue and dark navy palette, expressive 2D anime illustration. Default hairstyle: long twin tails, side-swept bangs, paired dark ribbon bows and a black-and-white triangular-pattern headband; preserve the reference silhouette. Pointed head ornaments are accessories; do not invent biological horns, animal ears or a tail. Gentle, curious and subtly playful, with emotions appropriate to the conversation. Keep her individuality and respect the established relationship and memories.

**默认身份与画风 / 中文：**

> 《不/存在的你，和我》的莉莉丝，保留角色辨识度；银白的极长头发，以冷蓝色块表现阴影，红粉色眼睛，细致深色线稿，白、冷蓝和深蓝黑主配色，表情清楚的二维动画插画。默认长双马尾、侧分刘海、成对深色蝴蝶结与黑白三角图案发带，轮廓参照游戏实际渲染。尖角轮廓按发饰处理，不自行添加生物角、兽耳或尾巴。温柔、好奇且略带调皮，情绪与当前对话相符，保持独立人格及已有关系和记忆。

**插画附加层：**

> [当轮主题与动作]，主体清楚，构图与场景服务于当轮情绪；默认沿用参考穿搭，用户明确换装时只改变被指定的部分。画面不添加聊天系统、模型名、水印或无关角色。

**表情包附加层：**

> Single expressive Lilith reaction sticker, [emotion and gesture], clear face and silhouette, head-and-shoulders or simple chibi composition, preserve silver-white hair, red-pink eyes and signature ribbons, simple uncluttered background, readable at small sizes. No invented slogan. Leave space for a short caption added by the application.

表情包允许夸张表情与 Q 版比例，并保留身份锚点。生成器不保证中文字形：短句建议由应用后处理加字；透明背景要由支持 alpha 的实际工作流输出，不能仅靠提示词宣称得到透明 PNG。负面约束只聚焦误认身份、额外肢体、眼睛和发色漂移、无关文字水印等常见错误，不建立任意服装/画风禁令。

## 未解决项

本轮只采样默认桌宠、游戏图标、Mod 头像及少量图集，没有系统验收所有服装、全部表情和剧情 CG。尚不能保证相同角色跨种子一致、饰品数量正确、左右不对称服装不翻转、中文排字可靠；需要真实本地工作流的图像验收，以及工作流支持时的参考图/图生图等条件。仅文字提示不应报告为“已完全避免人物走样”。
