"""Complete 44-character YSM specification registry for 千岁樱女高.

Verified 1-to-1 against all 42 turnaround sheets in `立绘/outputs_1216/`,
`立绘/1216提示词修改.txt`, `立绘/人设一览（1.16）.txt`, plus `山内潮` (from 1215 batch)
and `Dustie` (school mascot robot).

Colors are 0..255 sRGB tuples `(R, G, B)` for direct pixel-art atlas painting.
Coordinate convention (Bedrock / YSM front view):
  - Character faces -Z (towards viewer).
  - Viewer's LEFT  = Character's RIGHT (-X).
  - Viewer's RIGHT = Character's LEFT  (+X).
"""

from dataclasses import dataclass, field


@dataclass
class YSMCharSpec:
    char_id: str
    name_cn: str
    alias: str
    group: str                          # '1A', '1B', '2A', 'Teacher', 'Mascot'
    in_1216: bool = True
    height_cm: float = 162.0
    bust: str = "B"                     # 'flat', 'A', 'B', 'C', 'D'
    build: str = "normal"               # 'petite', 'slender', 'normal', 'athletic'
    skin: str = "fair"                  # 'fair', 'pale', 'tan'

    # Hair colors (sRGB 0..255)
    hair_color: tuple[int, int, int] = (34, 32, 38)
    hair_inner_color: tuple[int, int, int] | None = None    # True 2-sided inner dye
    hair_tip_color: tuple[int, int, int] | None = None      # Vertical ombre tip gradient
    hair_streak_color: tuple[int, int, int] | None = None   # Single bleached/dyed side streak
    hair_streak_side: str = "left"                          # 'left' (viewer-right) or 'right' (viewer-left)
    hair_split_color: tuple[int, int, int] | None = None    # Half-and-half hair (若岛春菜)
    hair_floral_right: bool = False                         # Botanical flowers on white half (若岛春菜)

    # Hair geometry
    hair_style: str = "shoulder_bob"
    # Supported hair_style values:
    #   'waist_long', 'wavy_long', 'mid_back', 'shoulder_long',
    #   'shoulder_bob', 'inward_bob', 'fluffy_wavy_bob', 'jellyfish_bob',
    #   'short_bob', 'short_fluffy', 'hime_cut',
    #   'twintails_long', 'high_ponytail', 'mid_ponytail', 'side_tail_left', 'side_braid'
    bangs: str = "straight"             # 'straight', 'm_bangs', 'side_sweep', 'asym', 'hime', 'curtain'
    hair_tip_flip: bool = False         # Outward flipped tips (叶山一色)
    ahoge: bool = False
    ahoge_style: str = "center"         # 'center', 'loop', 'twin_right' (白石绫音 right-side cowlicks)

    # Eyes & Face (character anatomical left/right!)
    # Note: In front view, eye_right is viewer-LEFT (-X), eye_left is viewer-RIGHT (+X).
    eye_left: tuple[int, int, int] = (92, 58, 36)
    eye_right: tuple[int, int, int] = (92, 58, 36)
    eye_pupil_color: tuple[int, int, int] | None = None     # Custom pupil color (元岛真理 blue, 若岛春菜 white)
    eye_style: str = "normal"           # 'normal', 'wide', 'tsurime', 'droopy', 'deadfish', 'glow_red'
    default_expr: str = "Neutral"       # 'Neutral', 'Smile', 'Cry', 'Angry', 'Surprised', 'Thinking'
    dark_circles: bool = False
    mole: str = "none"                  # 'none', 'eye_left', 'lip_left', 'mouth_left', 'mouth_right'
    scars: bool = False                 # 鹤见不由美 faint cheek/forearm scars

    # Outfit & Accessories
    outfit: str = "sailor_winter"       # 'sailor_winter', 'teacher_sumire', 'teacher_genko', 'teacher_fuyumi', 'robot_dustie'
    oversized_sleeves: bool = False     # 安房晴知 sleeves covering hands
    legwear: str = "white_socks"        # 'white_socks', 'black_tights', 'white_tights', 'bare'
    footwear: str = "loafers"           # 'loafers', 'white_sneakers', 'oxfords', 'heels', 'boots'
    accessories: list[str] = field(default_factory=list)
    notes: str = ""


CHARACTER_SPECS: list[YSMCharSpec] = [
    # =========================================================================
    # 高一A班 (Class 1-A) — 16 students
    # =========================================================================
    YSMCharSpec(
        char_id="01_kobayashi_misono", name_cn="小林 美园", alias="爱洛伊丝", group="1A",
        height_cm=172.0, bust="C",
        hair_color=(142, 88, 56), hair_style="shoulder_bob", bangs="straight",
        eye_left=(124, 74, 42), eye_right=(124, 74, 42), eye_style="wide",
        default_expr="Smile",
        notes="暖褐齐肩短发, 棕瞳, 172cm开朗文学辣妹",
    ),
    YSMCharSpec(
        char_id="04_uejou_ise", name_cn="上条 依瀬", alias="J", group="1A",
        height_cm=155.0, bust="A", build="petite",
        hair_color=(244, 206, 78), hair_style="twintails_long", bangs="straight",
        eye_left=(216, 42, 54), eye_right=(216, 42, 54), eye_style="tsurime",
        default_expr="Neutral",
        notes="亮金色过肩高双马尾, 锐利红瞳, 155cm傲娇",
    ),
    YSMCharSpec(
        char_id="05_sakuraba_hoshiki", name_cn="樱羽 星希", alias="灯", group="1A",
        height_cm=157.0, bust="B",
        hair_color=(168, 158, 152), hair_style="shoulder_bob", bangs="asym",
        eye_left=(56, 176, 196), eye_right=(56, 176, 196),
        accessories=["glasses_round_thin"],
        notes="灰米色齐肩短发, 青琉璃瞳, 细银圆框眼镜",
    ),
    YSMCharSpec(
        char_id="06_kojima_hakuhaku", name_cn="小岛 白白", alias="白々", group="1A",
        height_cm=162.0, bust="B",
        hair_color=(130, 96, 168), hair_style="mid_ponytail", bangs="straight",
        eye_left=(134, 86, 186), eye_right=(134, 86, 186),
        accessories=["earring_silver_rect_r"],
        notes="柔和紫发马尾, 紫瞳, 右耳(正面左)银色长方形金属耳坠",
    ),
    YSMCharSpec(
        char_id="08_akutagawa_hare", name_cn="芥川 晴", alias="Hare", group="1A",
        height_cm=160.0, bust="A",
        hair_color=(36, 36, 42), hair_inner_color=(240, 114, 158),
        hair_style="shoulder_long", bangs="straight",
        eye_left=(224, 62, 134), eye_right=(224, 62, 134), eye_style="droopy",
        dark_circles=True,
        notes="齐肩黑发+鲜粉真内挑染, 粉瞳+黑眼圈",
    ),
    YSMCharSpec(
        char_id="10_chihoshi_aisora", name_cn="千星 爱空", alias="回忆", group="1A",
        height_cm=161.0, bust="B",
        hair_color=(82, 54, 38), hair_tip_color=(242, 162, 46),
        hair_style="high_ponytail", bangs="m_bangs",
        eye_left=(224, 146, 36), eye_right=(224, 146, 36), eye_style="wide",
        default_expr="Smile",
        notes="深棕高马尾+琥珀橙发尾渐变, 琥珀瞳",
    ),
    YSMCharSpec(
        char_id="13_kasuga_hina", name_cn="春日 阳菜", alias="Alt", group="1A",
        height_cm=159.0, bust="A",
        hair_color=(134, 193, 102), hair_style="side_tail_left", bangs="straight",
        eye_left=(102, 98, 148), eye_right=(102, 98, 148),
        default_expr="Smile",
        accessories=["clip_white_bird_l"],
        notes="草绿(#86C166)短发+左侧(画面右)细长侧马尾+白色小鸟发卡, 灰紫蓝瞳",
    ),
    YSMCharSpec(
        char_id="19_momohara_yuu", name_cn="百原 优", alias="白翎优", group="1A",
        height_cm=163.0, bust="B",
        hair_color=(240, 242, 248), hair_style="inward_bob", bangs="straight",
        eye_left=(154, 72, 212), eye_right=(154, 72, 212), eye_style="wide",
        default_expr="Smile",
        notes="雪白过颈内扣短发, 亮紫瞳, 开朗笑容",
    ),
    YSMCharSpec(
        char_id="23_mori_kureimo", name_cn="森 暮薯", alias="土豆", group="1A",
        height_cm=163.0, bust="A",
        hair_color=(248, 146, 174), hair_inner_color=(36, 196, 194),
        hair_style="inward_bob", bangs="m_bangs", ahoge=True, ahoge_style="center",
        eye_left=(240, 196, 26), eye_right=(240, 196, 26), eye_style="wide",
        accessories=["clip_bandaid_both"],
        notes="粉发+青蓝真内挑染, 呆毛, 金黄瞳, 双侧创可贴发卡",
    ),
    YSMCharSpec(
        char_id="24_wakaba_nozomi", name_cn="若葉 望実", alias="索菲亚", group="1A",
        height_cm=153.0, bust="A", build="petite", skin="pale",
        hair_color=(168, 224, 176), hair_style="wavy_long", bangs="curtain",
        eye_left=(226, 186, 62), eye_right=(226, 186, 62),
        accessories=["glasses_round_thin"],
        notes="153cm浅薄荷绿微卷长发, 金瞳, 圆框细眼镜",
    ),
    YSMCharSpec(
        char_id="25_yamauchi_shioi", name_cn="山内 潮", alias="清风云竹", group="1A",
        in_1216=False,
        height_cm=165.0, bust="B",
        hair_color=(104, 68, 46), hair_style="shoulder_long", bangs="straight",
        eye_left=(48, 44, 52), eye_right=(48, 44, 52),
        accessories=["glasses_round_thin", "clip_snowflake_l"],
        notes="棕色披肩长发, 雪花银发卡, 圆框眼镜, 深黑瞳(补充自1215批)",
    ),
    YSMCharSpec(
        char_id="26_wakashima_haruna", name_cn="若岛 春菜", alias="sho", group="1A",
        height_cm=160.0, bust="B", skin="pale",
        hair_color=(248, 172, 188), hair_tip_color=(242, 82, 68),
        hair_split_color=(246, 245, 244), hair_floral_right=True,
        hair_style="wavy_long", bangs="straight", ahoge=True, ahoge_style="center",
        eye_left=(232, 62, 128), eye_right=(232, 62, 128),
        eye_pupil_color=(250, 248, 250),
        accessories=["clip_bronze_bird_l"],
        notes="半粉(枫红渐变)半白(花叶图案)微卷及肩发, 粉呆毛, 铜色小鸟发卡, 粉虹膜白瞳孔",
    ),
    YSMCharSpec(
        char_id="28_shiraishi_ayane", name_cn="白石 绫音", alias="秧歌", group="1A",
        height_cm=160.0, bust="C",
        hair_color=(82, 94, 86), hair_style="mid_back", bangs="asym",
        ahoge=True, ahoge_style="twin_right",
        eye_left=(42, 184, 114), eye_right=(42, 184, 114), eye_style="droopy",
        notes="灰墨绿长直发, 右侧双撮翘毛, 翡翠绿瞳, C罩杯",
    ),
    YSMCharSpec(
        char_id="29_sora_kuchinashi", name_cn="空 栀子", alias="栀子", group="1A",
        height_cm=160.0, bust="B",
        hair_color=(242, 244, 248), hair_inner_color=(232, 40, 38),
        hair_style="inward_bob", bangs="straight",
        eye_left=(242, 202, 28), eye_right=(242, 202, 28), eye_style="wide",
        default_expr="Smile",
        notes="白色内扣齐肩波波头+鲜红真内挑染, 明金瞳, 阳光开朗",
    ),
    YSMCharSpec(
        char_id="30_miyazaki_yoza", name_cn="宫崎 余座", alias="鱼座", group="1A",
        height_cm=163.0, bust="D",
        hair_color=(154, 102, 64), hair_style="shoulder_bob", bangs="straight",
        eye_left=(202, 122, 44), eye_right=(202, 122, 44), eye_style="wide",
        default_expr="Smile",
        notes="暖褐齐肩短发, 琥珀暖棕瞳(#CA7A2C), D罩杯",
    ),
    YSMCharSpec(
        char_id="38_fujiwara_hikaru", name_cn="藤原 慧晴", alias="小不点儿先生", group="1A",
        height_cm=164.0, bust="B",
        hair_color=(126, 86, 128), hair_style="side_braid", bangs="straight",
        eye_left=(184, 96, 162), eye_right=(184, 96, 162),
        accessories=["bow_red_braid_l"],
        notes="暖梅紫及肩发+左侧麻花辫与红蝴蝶结, 紫粉瞳",
    ),
    YSMCharSpec(
        char_id="45_uehara_haruka", name_cn="上原 遥", alias="Luminous", group="1A",
        height_cm=163.0, bust="B",
        hair_color=(202, 164, 134), hair_style="low_bun", bangs="side_sweep",
        eye_left=(118, 134, 174), eye_right=(118, 134, 174),
        default_expr="Neutral",
        notes="奶茶棕过肩直发颈后松散低发髻+三七偏分斜刘海+下颌鬓角碎发, 雾灰蓝瞳, 学生会/爵士乐部",
    ),

    # =========================================================================
    # 高一B班 (Class 1-B) — 16 students
    # =========================================================================
    YSMCharSpec(
        char_id="02_kamiya_endzu", name_cn="神谷 遠終", alias="Ends", group="1B",
        height_cm=167.0, bust="B", skin="pale",
        hair_color=(232, 224, 248), hair_style="waist_long", bangs="straight",
        # Per 1216 sheet & 1216提示词修改.txt:
        # Front viewer-LEFT (char RIGHT eye) = royal blue; viewer-RIGHT (char LEFT eye) = deep red!
        eye_right=(34, 142, 240), eye_left=(216, 26, 44),
        notes="浅淡紫白及腰长直发, 画面左宝蓝右深红异色瞳",
    ),
    YSMCharSpec(
        char_id="03_amemiya_nauta", name_cn="雨宮 泣歌", alias="娜歌", group="1B",
        height_cm=165.0, bust="D",
        hair_color=(42, 50, 106), hair_tip_color=None,
        hair_style="waist_long", bangs="straight",
        eye_left=(156, 62, 186), eye_right=(156, 62, 186),
        mole="lip_left",
        accessories=["glasses_red_deco"],
        notes="深藏青蓝及腰长直发(更新三视图，无青色渐变), 紫瞳, 红框眼镜, 唇左下痣, D罩杯",
    ),
    YSMCharSpec(
        char_id="09_hayashi_yuya", name_cn="林 游野", alias="长7溯时", group="1B",
        height_cm=158.0, bust="B", skin="pale",
        hair_color=(240, 242, 248), hair_style="mid_back", bangs="straight",
        eye_left=(56, 146, 236), eye_right=(56, 146, 236), eye_style="wide",
        notes="雪白过肩长发, 清澈蓝瞳",
    ),
    YSMCharSpec(
        char_id="11_nikaido_ushio", name_cn="二阶堂 汐", alias="穆云诗岚", group="1B",
        height_cm=155.0, bust="A", build="petite", skin="pale",
        hair_color=(244, 244, 248), hair_tip_color=(244, 230, 148),
        hair_style="waist_long", bangs="straight",
        eye_left=(44, 42, 48), eye_right=(44, 42, 48),
        legwear="white_tights",
        accessories=["clips_two_black_l"],
        notes="雪白长发+淡黄发尾, 深黑瞳, 左侧双黑发卡, 白色连裤袜",
    ),
    YSMCharSpec(
        char_id="14_kube_sachiko", name_cn="九部 幸子", alias="方块", group="1B",
        height_cm=178.0, bust="B", build="athletic",
        hair_color=(44, 38, 36), hair_style="short_bob", bangs="straight",
        eye_left=(68, 62, 74), eye_right=(68, 62, 74), eye_style="wide",
        accessories=["paper_bag_eyeholes"],
        notes="178cm高挑, 折叠牛皮纸袋头套(戳出双目孔露出调皮深瞳)",
    ),
    YSMCharSpec(
        char_id="17_kaki_gensou", name_cn="禾祺 弦溯", alias="084", group="1B",
        height_cm=156.0, bust="A", skin="tan",
        hair_color=(244, 198, 92), hair_style="fluffy_wavy_bob", bangs="asym",
        ahoge=True, ahoge_style="center",
        eye_left=(216, 46, 56), eye_right=(216, 46, 56), eye_style="wide",
        default_expr="Smile",
        accessories=["clip_stars_silver"],
        notes="蓬松金黄卷发齐肩波波头+呆毛, 银色星星发卡, 小麦色皮肤, 红瞳",
    ),
    YSMCharSpec(
        char_id="20_kanagawa_saiun", name_cn="神奈川 彩云", alias="拼好饭", group="1B",
        height_cm=165.0, bust="flat", build="slender", skin="pale",
        hair_color=(220, 224, 228), hair_style="shoulder_bob", bangs="straight",
        ahoge=True, ahoge_style="center",
        eye_left=(165, 222, 228), eye_right=(165, 222, 228), eye_style="wide",
        default_expr="Smile",
        accessories=["ring_black_titanium_l"],
        notes="银白齐肩短发+呆毛, 清澈天蓝瞳(#A5DEE4), 纤瘦, 左手黑钛戒指",
    ),
    YSMCharSpec(
        char_id="21_tachibana_kurage", name_cn="橘 海月", alias="水母", group="1B",
        height_cm=167.0, bust="B",
        hair_color=(188, 226, 244), hair_style="jellyfish_bob", bangs="straight",
        eye_left=(42, 42, 48), eye_right=(42, 42, 48), eye_style="normal",
        notes="浅冰蓝真水母头(圆润波波头伞盖+过肩长直后发触须), 深黑瞳",
    ),
    YSMCharSpec(
        char_id="22_tsukino_chiaki", name_cn="月野 千秋", alias="企鹅", group="1B",
        height_cm=159.0, bust="A",
        hair_color=(32, 34, 40), hair_streak_color=(242, 244, 248), hair_streak_side="right",
        hair_style="short_fluffy", bangs="asym", ahoge=True, ahoge_style="center",
        eye_left=(62, 66, 76), eye_right=(62, 66, 76),
        accessories=["glasses_round_black"],
        notes="蓬松黑短发+画面左侧白挑染发缕+呆毛, 黑圆框眼镜",
    ),
    YSMCharSpec(
        char_id="27_hoshino_miyu", name_cn="星野 美由", alias="章鱼", group="1B",
        height_cm=163.0, bust="B",
        hair_color=(34, 32, 38), hair_inner_color=(248, 178, 206),
        hair_style="twintails_long", bangs="asym",
        eye_left=(42, 38, 44), eye_right=(42, 38, 44), eye_style="wide",
        mole="mouth_left", default_expr="Smile",
        notes="黑色过肩双马尾+浅粉地雷系挑染发缕, 深黑瞳, 嘴角小痣",
    ),
    YSMCharSpec(
        char_id="31_ishizaka_konan", name_cn="诸星 实", alias="石坂小南", group="1B",
        height_cm=170.0, bust="C",
        hair_color=(42, 72, 168), hair_style="hime_cut", bangs="hime",
        eye_left=(238, 194, 42), eye_right=(238, 194, 42),
        accessories=["earring_diamond_r"],
        notes="170cm深宝蓝公主切长直发, 金瞳, 右耳银色菱形耳钉, C罩杯",
    ),
    YSMCharSpec(
        char_id="34_natsukoi", name_cn="夏恋", alias="Natsukoi", group="1B",
        height_cm=170.0, bust="A",
        hair_color=(32, 32, 38), hair_style="high_ponytail", bangs="straight",
        eye_left=(44, 42, 48), eye_right=(44, 42, 48),
        accessories=["glasses_silver_rect"],
        notes="170cm黑色高马尾, 眼镜, 黑瞳",
    ),
    YSMCharSpec(
        char_id="35_sakisawa_yoi", name_cn="鹭沢 宵", alias="527", group="1B",
        height_cm=158.0, bust="A", build="slender", skin="pale",
        hair_color=(189, 192, 186), hair_streak_color=(248, 250, 252), hair_streak_side="left",
        hair_style="short_fluffy", bangs="asym", ahoge=True, ahoge_style="loop",
        eye_left=(226, 26, 42), eye_right=(226, 26, 42), eye_style="glow_red",
        accessories=["long_white_ribbons"],
        notes="灰发(#BDC0BA)+左侧漂白挑染+圆环呆毛+两根超长半透明白发带, 红瞳",
    ),
    YSMCharSpec(
        char_id="36_shinomiya_itsuki", name_cn="四宫 五月", alias="五月的安稳", group="1B",
        height_cm=157.0, bust="A", build="slender",
        hair_color=(34, 34, 40), hair_style="shoulder_bob", bangs="curtain",
        eye_left=(98, 62, 152), eye_right=(98, 62, 152), eye_style="droopy",
        notes="黑色齐肩短发, 纤瘦, 垂眼深紫瞳",
    ),
    YSMCharSpec(
        char_id="37_awa_haruchi", name_cn="安房 晴知", alias="祥祈爱星", group="1B",
        height_cm=147.0, bust="A", build="petite",
        hair_color=(34, 38, 36), hair_inner_color=(52, 174, 46),
        hair_style="shoulder_long", bangs="straight",
        eye_left=(148, 72, 222), eye_right=(148, 72, 222), eye_style="wide",
        oversized_sleeves=True, default_expr="Smile",
        notes="147cm最娇小, 过肩黑发+翠绿真内挑染, 紫瞳, 偏大萌袖盖手",
    ),
    YSMCharSpec(
        char_id="40_minazuki_ritsuko", name_cn="水無月 律子", alias="编曲师", group="1B",
        height_cm=165.0, bust="B",
        hair_color=(166, 206, 232), hair_tip_color=(32, 88, 192),
        hair_style="wavy_long", bangs="side_sweep",
        eye_left=(186, 182, 114), eye_right=(186, 182, 114),
        notes="浅水蓝微卷披肩发末端海蓝渐变, 浅金古典瞳",
    ),

    # =========================================================================
    # 高二A班 (Class 2-A) — 8 students
    # =========================================================================
    YSMCharSpec(
        char_id="07_yagyu_ayase", name_cn="柳生 绫濑", alias="明鸣", group="2A",
        height_cm=161.0, bust="B",
        hair_color=(68, 156, 174), hair_style="waist_long", bangs="side_sweep",
        eye_left=(46, 56, 68), eye_right=(46, 56, 68), eye_style="tsurime",
        legwear="black_tights",
        notes="水青色及腰长发斜刘海, 锐利深瞳, 黑色连裤袜",
    ),
    YSMCharSpec(
        char_id="12_hayama_isshiki", name_cn="葉山 一色", alias="Lu", group="2A",
        height_cm=165.0, bust="B",
        hair_color=(222, 154, 58), hair_style="short_fluffy", hair_tip_flip=True, bangs="asym",
        eye_left=(76, 54, 38), eye_right=(76, 54, 38), eye_style="tsurime",
        notes="郁金橙金色外翘短发, 严肃锐利深棕瞳",
    ),
    YSMCharSpec(
        char_id="15_kojiro_natsuka", name_cn="神代 夏歌", alias="客服", group="2A",
        height_cm=165.0, bust="D", skin="pale",
        hair_color=(244, 245, 248), hair_style="waist_long", bangs="straight",
        eye_left=(184, 24, 48), eye_right=(184, 24, 48), eye_style="deadfish",
        dark_circles=True, mole="eye_left",
        notes="雪白及腰长直发, 无高光红宝石眼+黑眼圈+左眼角泪痣, D罩杯",
    ),
    YSMCharSpec(
        char_id="16_byakuya_hanako", name_cn="白夜 花子", alias="百话先生", group="2A",
        height_cm=173.0, bust="B",
        hair_color=(32, 32, 38), hair_style="inward_bob", bangs="straight",
        eye_left=(44, 42, 48), eye_right=(44, 42, 48),
        accessories=["glasses_double_bridge"],
        notes="173cm蓬松齐肩黑短发, 黑瞳, 银色双横梁眼镜",
    ),
    YSMCharSpec(
        char_id="18_sasaki_ichigo", name_cn="佐佐木 一恋", alias="霾雨", group="2A",
        height_cm=168.0, bust="B", build="slender",
        hair_color=(188, 56, 54), hair_style="short_bob", bangs="side_sweep",
        eye_left=(116, 68, 42), eye_right=(116, 68, 42), eye_style="tsurime",
        accessories=["glasses_black_thick"],
        notes="168cm红色短发, 黑框眼镜, 褐瞳",
    ),
    YSMCharSpec(
        char_id="32_motoshima_mari", name_cn="元岛 真理", alias="做人", group="2A",
        height_cm=165.0, bust="B",
        hair_color=(34, 36, 44), hair_inner_color=(158, 218, 244),
        hair_style="inward_bob", bangs="straight",
        eye_left=(232, 114, 186), eye_right=(232, 114, 186),
        eye_pupil_color=(62, 152, 232),
        notes="黑色内扣短发+浅冰蓝内挑染, 粉虹膜+蓝瞳孔双色眼",
    ),
    YSMCharSpec(
        char_id="33_ogawa_shiro", name_cn="小川 白", alias="雪地银狼", group="2A",
        height_cm=168.0, bust="flat", build="slender", skin="pale",
        hair_color=(226, 228, 234), hair_style="short_fluffy", bangs="asym",
        eye_left=(178, 186, 198), eye_right=(178, 186, 198),
        notes="168cm银白短发银瞳, 纤瘦怪力少女",
    ),
    YSMCharSpec(
        char_id="39_kodaiji_nogi", name_cn="高台寺 晚禾", alias="祐天寺若麦", group="2A",
        height_cm=178.0, bust="C", build="athletic",
        hair_color=(122, 92, 154), hair_streak_color=(76, 196, 248), hair_streak_side="left",
        hair_style="high_ponytail", bangs="side_sweep",
        eye_left=(128, 72, 176), eye_right=(128, 72, 176),
        default_expr="Smile",
        accessories=["earpiece_lime_r", "necklace_green_leaf"],
        notes="178cm紫罗兰高马尾+左侧(画面右)天蓝挑染, 淡青绿单耳耳机, 翠绿叶形项链",
    ),

    # =========================================================================
    # 教职员工 (Teachers) — 3 teachers
    # =========================================================================
    YSMCharSpec(
        char_id="42_kasumisawa_sumire", name_cn="霞沢 堇", alias="堇老师", group="Teacher",
        height_cm=167.0, bust="B", skin="pale",
        hair_color=(36, 36, 40), hair_style="wavy_long", bangs="side_sweep",
        eye_left=(146, 98, 146), eye_right=(146, 98, 146), eye_style="tsurime",
        outfit="teacher_sumire", legwear="bare", footwear="oxfords",
        accessories=["glasses_half_rim", "clip_white_leaf_l"],
        notes="文艺科教师, 微卷中长黑发+左侧白叶发饰, 半框眼镜, 黑白砖红构成主义西装+深蓝修身长裤",
    ),
    YSMCharSpec(
        char_id="43_amamiya_genko", name_cn="雨宫 弦子", alias="乌伊卡", group="Teacher",
        height_cm=169.0, bust="C", skin="pale",
        hair_color=(168, 154, 138), hair_style="mid_back", bangs="curtain",
        eye_left=(194, 196, 202), eye_right=(194, 196, 202), eye_style="droopy",
        dark_circles=True,
        outfit="teacher_genko", legwear="black_tights", footwear="heels",
        notes="23岁教师, 灰棕长发, 极淡灰失焦眼+黑眼圈, 驼色西装+米白衬衫+黑色包臀铅笔裙+黑丝高跟",
    ),
    YSMCharSpec(
        char_id="44_tsurumi_fuyumi", name_cn="鶴見 不由美", alias="鹤见老师", group="Teacher",
        height_cm=179.0, bust="D", build="athletic",
        hair_color=(238, 240, 244), hair_style="short_fluffy", bangs="side_sweep",
        # Per 1216 sheet & 1216提示词修改.txt:
        # Front viewer-LEFT (char RIGHT eye) = cyan-teal; viewer-RIGHT (char LEFT eye) = crimson-red!
        eye_right=(22, 186, 168), eye_left=(204, 24, 52), eye_style="tsurime",
        scars=True,
        outfit="teacher_fuyumi", legwear="bare", footwear="boots",
        notes="179cm退役排球教师, 健硕身形, 雪白短发, 画面左青右红异色瞳, 军绿卷袖衬衫+砖红内搭+深灰蓝长裤+棕短靴",
    ),

    # =========================================================================
    # 校园特殊角色 (Mascot / Robot) — 1 mascot
    # =========================================================================
    YSMCharSpec(
        char_id="41_dustie_kelovasah", name_cn="Dustie·Kelovasah", alias="扫地神僧", group="Mascot",
        in_1216=False,
        height_cm=18.0, outfit="robot_dustie",
        notes="教学楼专用方块像素风扫地机器人(禁止上二楼)",
    ),
]

SPEC_BY_ID: dict[str, YSMCharSpec] = {s.char_id: s for s in CHARACTER_SPECS}
