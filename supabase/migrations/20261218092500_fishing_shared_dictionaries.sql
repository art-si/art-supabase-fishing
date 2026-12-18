-- Shared Fishing options. The public API exposes active choices only.
set local lock_timeout = '5s';
create table fishing_private.dict_type (
  code text primary key, name text not null, editable boolean not null default false,
  sort int not null
);
create table fishing_private.dictionary (
  code text not null references fishing_private.dict_type(code),
  value text not null check(length(value) between 1 and 64),
  label text not null check(length(label) between 1 and 64),
  sort int not null check(sort between 0 and 9999),
  status text not null default '1' check(status in ('0','1')),
  version int not null default 1, parent_id text, parent_name text,
  primary key(code,value)
);
alter table fishing_private.dict_type enable row level security;
alter table fishing_private.dictionary enable row level security;
revoke all on fishing_private.dict_type,fishing_private.dictionary from public,anon,authenticated;

insert into fishing_private.dict_type(code,name,editable,sort) values
  ('fishingMethod','常用钓法',true,10),
  ('fishSpecies','鱼种',true,20),
  ('fishingBait','饵料',true,30),
  ('fishingAdditive','添加剂',true,40),
  ('experienceTopic','心得主题',true,50),
  ('waterType','水域类型',true,60),
  ('spotFee','费用说明',true,70),
  ('weightUnit','重量单位',false,80),
  ('audience','分享范围',false,90),
  ('fishingStatus','垂钓状态',false,100),
  ('postKind','发布类型',false,110),
  ('waterReportCategory','水域线索类别',false,120),
  ('fishingState','内容与账号状态',false,130),
  ('fishingKind','管理对象',false,140),
  ('fishingDecision','处理方式',false,150),
  ('fishingCity','省市',false,200);
insert into fishing_private.dictionary(code,value,label,sort) values
  ('fishingMethod','台钓','台钓',10),
  ('fishingMethod','传统钓','传统钓',20),
  ('fishingMethod','路亚','路亚',30),
  ('fishingMethod','海竿','海竿',40),
  ('fishingMethod','筏钓','筏钓',50),
  ('fishingMethod','矶钓','矶钓',60),
  ('fishingMethod','飞蝇钓','飞蝇钓',70),
  ('fishingMethod','冰钓','冰钓',80),
  ('fishSpecies','鲫鱼','鲫鱼',10),
  ('fishSpecies','鲤鱼','鲤鱼',20),
  ('fishSpecies','草鱼','草鱼',30),
  ('fishSpecies','青鱼','青鱼',40),
  ('fishSpecies','翘嘴','翘嘴',50),
  ('fishSpecies','鲢鳙','鲢鳙',60),
  ('fishSpecies','鲈鱼','鲈鱼',70),
  ('fishSpecies','黑鱼','黑鱼',80),
  ('fishSpecies','黄颡鱼','黄颡鱼',90),
  ('fishSpecies','鳊鱼','鳊鱼',100),
  ('fishSpecies','白条','白条',110),
  ('fishSpecies','鲮鱼','鲮鱼',120),
  ('fishSpecies','罗非鱼','罗非鱼',130),
  ('fishSpecies','鳜鱼','鳜鱼',140),
  ('fishSpecies','马口','马口',150),
  ('fishSpecies','鲶鱼','鲶鱼',160),
  ('fishingBait','蚯蚓','蚯蚓',10),
  ('fishingBait','红虫','红虫',20),
  ('fishingBait','玉米','玉米',30),
  ('fishingBait','麦粒','麦粒',40),
  ('fishingBait','颗粒饵','颗粒饵',50),
  ('fishingBait','商品饵','商品饵',60),
  ('fishingBait','拉饵','拉饵',70),
  ('fishingBait','搓饵','搓饵',80),
  ('fishingBait','活虾','活虾',90),
  ('fishingBait','螺蛳','螺蛳',100),
  ('fishingBait','蓝鲫','蓝鲫',110),
  ('fishingBait','九一八','九一八',120),
  ('fishingBait','速攻','速攻',130),
  ('fishingBait','螺鲤','螺鲤',140),
  ('fishingBait','大板鲫','大板鲫',150),
  ('fishingBait','米诺','米诺',160),
  ('fishingBait','亮片','亮片',170),
  ('fishingBait','软虫','软虫',180),
  ('fishingBait','铅笔','铅笔',190),
  ('fishingBait','波爬','波爬',200),
  ('fishingAdditive','果酸','果酸',10),
  ('fishingAdditive','氨基酸','氨基酸',20),
  ('fishingAdditive','甜菜碱','甜菜碱',30),
  ('fishingAdditive','虾油','虾油',40),
  ('fishingAdditive','红薯膏','红薯膏',50),
  ('fishingAdditive','玉米香精','玉米香精',60),
  ('fishingAdditive','蜂蜜','蜂蜜',70),
  ('fishingAdditive','黑糖','黑糖',80),
  ('fishingAdditive','药酒','药酒',90),
  ('experienceTopic','钓法技巧','钓法技巧',10),
  ('experienceTopic','饵料搭配','饵料搭配',20),
  ('experienceTopic','钓位选择','钓位选择',30),
  ('experienceTopic','装备心得','装备心得',40),
  ('experienceTopic','鱼情观察','鱼情观察',50),
  ('experienceTopic','出钓见闻','出钓见闻',60),
  ('waterType','自然水域','自然水域',10),
  ('waterType','水库','水库',20),
  ('waterType','钓场','钓场',30),
  ('waterType','其他','其他',40),
  ('spotFee','未核实','未核实',10),
  ('spotFee','免费','免费',20),
  ('spotFee','收费，出行前向经营方核实','收费，出行前向经营方核实',30),
  ('weightUnit','kg','公斤（kg）',10),
  ('weightUnit','jin','斤',20),
  ('audience','public','公开',10),
  ('audience','private','仅自己',20),
  ('fishingStatus','allowed','可钓',10),
  ('fishingStatus','prohibited','禁钓',20),
  ('postKind','catch','晒渔获',10),
  ('postKind','experience','分享心得',20),
  ('waterReportCategory','electric','疑似电鱼',10),
  ('waterReportCategory','net','疑似违规网捕',20),
  ('waterReportCategory','poison','疑似毒鱼／炸鱼',30),
  ('waterReportCategory','other','其他水域问题',40),
  ('fishingState','pending','待处理',10),
  ('fishingState','published','已发布',20),
  ('fishingState','hidden','已隐藏',30),
  ('fishingState','rejected','已退回',40),
  ('fishingState','actioned','已处理',50),
  ('fishingState','dismissed','未采取措施',60),
  ('fishingState','unavailable','内容不可用',70),
  ('fishingState','member','普通钓友',80),
  ('fishingState','moderator','审核员',90),
  ('fishingState','owner','站点管理员',100),
  ('fishingState','muted','限制发言',110),
  ('fishingState','enabled','已开启',120),
  ('fishingState','disabled','已关闭',130),
  ('fishingState','suspended','已停用',140),
  ('fishingState','active','正常',150),
  ('fishingState','review','待核验',160),
  ('fishingState','withdrawn','已撤下',170),
  ('fishingKind','post','动态',10),
  ('fishingKind','spot','钓位',20),
  ('fishingKind','comment','评论',30),
  ('fishingKind','profile','钓友资料',40),
  ('fishingKind','catch','渔获',50),
  ('fishingKind','experience','心得',60),
  ('fishingKind','reply','回复',70),
  ('fishingKind','discussion','讨论',80),
  ('fishingKind','zone','禁钓提醒',90),
  ('fishingKind','official','官方禁钓区',100),
  ('fishingKind','lead','钓位线索',110),
  ('fishingKind','report','举报',120),
  ('fishingKind','settings','社区设置',130),
  ('fishingKind','users','钓友管理',140),
  ('fishingKind','discussions','钓位讨论',150),
  ('fishingKind','leads','钓位线索',160),
  ('fishingKind','dictionaries','业务字典',170),
  ('fishingDecision','grant','授予审核权限',10),
  ('fishingDecision','revoke','撤销审核权限',20),
  ('fishingDecision','mute1','限制发言 1 天',30),
  ('fishingDecision','mute7','限制发言 7 天',40),
  ('fishingDecision','mute30','限制发言 30 天',50),
  ('fishingDecision','unmute','解除发言限制',60),
  ('fishingDecision','enable','开启评论',70),
  ('fishingDecision','disable','关闭评论',80),
  ('fishingDecision','withdraw','撤下线索',90),
  ('fishingDecision','recheck','送回核验',100),
  ('fishingDecision','hide','隐藏内容并结案',110),
  ('fishingDecision','dismiss','保留内容并结案',120),
  ('fishingDecision','unavailable','按内容不可用结案',130),
  ('fishingDecision','approve','通过审核',140),
  ('fishingDecision','reject','退回内容',150),
  ('fishingDecision','restore','恢复发布',160),
  ('fishingDecision','unpublish','隐藏内容',170),
  ('fishingDecision','remove_notice','撤下公告',180),
  ('fishingDecision','edit_profile','编辑资料',190),
  ('fishingDecision','disable_account','停用账号',200),
  ('fishingDecision','enable_account','恢复账号',210),
  ('fishingDecision','delete_account','永久删除账号',220),
  ('fishingDecision','save_option','更新字典',230);

-- Same offline source as supabase-mobile-fishing, @vant/area-data 2.2.0 (MIT).
-- See area-data.LICENSE.txt. Preserve municipality codes and the mobile order.
insert into fishing_private.dictionary(code,value,label,sort,parent_id,parent_name)
select 'fishingCity',c.item->>0,c.item->>1,row_number() over(order by p.ord,c.ord),p.id,p.province
from (values
  ('110000','北京市',0,'[["110000","北京市"]]'::jsonb),
  ('120000','天津市',1,'[["120000","天津市"]]'::jsonb),
  ('130000','河北省',2,'[["130100","石家庄市"],["130200","唐山市"],["130300","秦皇岛市"],["130400","邯郸市"],["130500","邢台市"],["130600","保定市"],["130700","张家口市"],["130800","承德市"],["130900","沧州市"],["131000","廊坊市"],["131100","衡水市"]]'::jsonb),
  ('140000','山西省',3,'[["140100","太原市"],["140200","大同市"],["140300","阳泉市"],["140400","长治市"],["140500","晋城市"],["140600","朔州市"],["140700","晋中市"],["140800","运城市"],["140900","忻州市"],["141000","临汾市"],["141100","吕梁市"]]'::jsonb),
  ('150000','内蒙古自治区',4,'[["150100","呼和浩特市"],["150200","包头市"],["150300","乌海市"],["150400","赤峰市"],["150500","通辽市"],["150600","鄂尔多斯市"],["150700","呼伦贝尔市"],["150800","巴彦淖尔市"],["150900","乌兰察布市"],["152200","兴安盟"],["152500","锡林郭勒盟"],["152900","阿拉善盟"]]'::jsonb),
  ('210000','辽宁省',5,'[["210100","沈阳市"],["210200","大连市"],["210300","鞍山市"],["210400","抚顺市"],["210500","本溪市"],["210600","丹东市"],["210700","锦州市"],["210800","营口市"],["210900","阜新市"],["211000","辽阳市"],["211100","盘锦市"],["211200","铁岭市"],["211300","朝阳市"],["211400","葫芦岛市"]]'::jsonb),
  ('220000','吉林省',6,'[["220100","长春市"],["220200","吉林市"],["220300","四平市"],["220400","辽源市"],["220500","通化市"],["220600","白山市"],["220700","松原市"],["220800","白城市"],["222400","延边朝鲜族自治州"]]'::jsonb),
  ('230000','黑龙江省',7,'[["230100","哈尔滨市"],["230200","齐齐哈尔市"],["230300","鸡西市"],["230400","鹤岗市"],["230500","双鸭山市"],["230600","大庆市"],["230700","伊春市"],["230800","佳木斯市"],["230900","七台河市"],["231000","牡丹江市"],["231100","黑河市"],["231200","绥化市"],["232700","大兴安岭地区"]]'::jsonb),
  ('310000','上海市',8,'[["310000","上海市"]]'::jsonb),
  ('320000','江苏省',9,'[["320100","南京市"],["320200","无锡市"],["320300","徐州市"],["320400","常州市"],["320500","苏州市"],["320600","南通市"],["320700","连云港市"],["320800","淮安市"],["320900","盐城市"],["321000","扬州市"],["321100","镇江市"],["321200","泰州市"],["321300","宿迁市"]]'::jsonb),
  ('330000','浙江省',10,'[["330100","杭州市"],["330200","宁波市"],["330300","温州市"],["330400","嘉兴市"],["330500","湖州市"],["330600","绍兴市"],["330700","金华市"],["330800","衢州市"],["330900","舟山市"],["331000","台州市"],["331100","丽水市"]]'::jsonb),
  ('340000','安徽省',11,'[["340100","合肥市"],["340200","芜湖市"],["340300","蚌埠市"],["340400","淮南市"],["340500","马鞍山市"],["340600","淮北市"],["340700","铜陵市"],["340800","安庆市"],["341000","黄山市"],["341100","滁州市"],["341200","阜阳市"],["341300","宿州市"],["341500","六安市"],["341600","亳州市"],["341700","池州市"],["341800","宣城市"]]'::jsonb),
  ('350000','福建省',12,'[["350100","福州市"],["350200","厦门市"],["350300","莆田市"],["350400","三明市"],["350500","泉州市"],["350600","漳州市"],["350700","南平市"],["350800","龙岩市"],["350900","宁德市"]]'::jsonb),
  ('360000','江西省',13,'[["360100","南昌市"],["360200","景德镇市"],["360300","萍乡市"],["360400","九江市"],["360500","新余市"],["360600","鹰潭市"],["360700","赣州市"],["360800","吉安市"],["360900","宜春市"],["361000","抚州市"],["361100","上饶市"]]'::jsonb),
  ('370000','山东省',14,'[["370100","济南市"],["370200","青岛市"],["370300","淄博市"],["370400","枣庄市"],["370500","东营市"],["370600","烟台市"],["370700","潍坊市"],["370800","济宁市"],["370900","泰安市"],["371000","威海市"],["371100","日照市"],["371300","临沂市"],["371400","德州市"],["371500","聊城市"],["371600","滨州市"],["371700","菏泽市"]]'::jsonb),
  ('410000','河南省',15,'[["410100","郑州市"],["410200","开封市"],["410300","洛阳市"],["410400","平顶山市"],["410500","安阳市"],["410600","鹤壁市"],["410700","新乡市"],["410800","焦作市"],["410900","濮阳市"],["411000","许昌市"],["411100","漯河市"],["411200","三门峡市"],["411300","南阳市"],["411400","商丘市"],["411500","信阳市"],["411600","周口市"],["411700","驻马店市"],["419001","济源市"]]'::jsonb),
  ('420000','湖北省',16,'[["420100","武汉市"],["420200","黄石市"],["420300","十堰市"],["420500","宜昌市"],["420600","襄阳市"],["420700","鄂州市"],["420800","荆门市"],["420900","孝感市"],["421000","荆州市"],["421100","黄冈市"],["421200","咸宁市"],["421300","随州市"],["422800","恩施土家族苗族自治州"],["429004","仙桃市"],["429005","潜江市"],["429006","天门市"],["429021","神农架林区"]]'::jsonb),
  ('430000','湖南省',17,'[["430100","长沙市"],["430200","株洲市"],["430300","湘潭市"],["430400","衡阳市"],["430500","邵阳市"],["430600","岳阳市"],["430700","常德市"],["430800","张家界市"],["430900","益阳市"],["431000","郴州市"],["431100","永州市"],["431200","怀化市"],["431300","娄底市"],["433100","湘西土家族苗族自治州"]]'::jsonb),
  ('440000','广东省',18,'[["440100","广州市"],["440200","韶关市"],["440300","深圳市"],["440400","珠海市"],["440500","汕头市"],["440600","佛山市"],["440700","江门市"],["440800","湛江市"],["440900","茂名市"],["441200","肇庆市"],["441300","惠州市"],["441400","梅州市"],["441500","汕尾市"],["441600","河源市"],["441700","阳江市"],["441800","清远市"],["441900","东莞市"],["442000","中山市"],["445100","潮州市"],["445200","揭阳市"],["445300","云浮市"]]'::jsonb),
  ('450000','广西壮族自治区',19,'[["450100","南宁市"],["450200","柳州市"],["450300","桂林市"],["450400","梧州市"],["450500","北海市"],["450600","防城港市"],["450700","钦州市"],["450800","贵港市"],["450900","玉林市"],["451000","百色市"],["451100","贺州市"],["451200","河池市"],["451300","来宾市"],["451400","崇左市"]]'::jsonb),
  ('460000','海南省',20,'[["460100","海口市"],["460200","三亚市"],["460300","三沙市"],["460400","儋州市"],["469001","五指山市"],["469002","琼海市"],["469005","文昌市"],["469006","万宁市"],["469007","东方市"],["469021","定安县"],["469022","屯昌县"],["469023","澄迈县"],["469024","临高县"],["469025","白沙黎族自治县"],["469026","昌江黎族自治县"],["469027","乐东黎族自治县"],["469028","陵水黎族自治县"],["469029","保亭黎族苗族自治县"],["469030","琼中黎族苗族自治县"]]'::jsonb),
  ('500000','重庆市',21,'[["500000","重庆市"]]'::jsonb),
  ('510000','四川省',22,'[["510100","成都市"],["510300","自贡市"],["510400","攀枝花市"],["510500","泸州市"],["510600","德阳市"],["510700","绵阳市"],["510800","广元市"],["510900","遂宁市"],["511000","内江市"],["511100","乐山市"],["511300","南充市"],["511400","眉山市"],["511500","宜宾市"],["511600","广安市"],["511700","达州市"],["511800","雅安市"],["511900","巴中市"],["512000","资阳市"],["513200","阿坝藏族羌族自治州"],["513300","甘孜藏族自治州"],["513400","凉山彝族自治州"]]'::jsonb),
  ('520000','贵州省',23,'[["520100","贵阳市"],["520200","六盘水市"],["520300","遵义市"],["520400","安顺市"],["520500","毕节市"],["520600","铜仁市"],["522300","黔西南布依族苗族自治州"],["522600","黔东南苗族侗族自治州"],["522700","黔南布依族苗族自治州"]]'::jsonb),
  ('530000','云南省',24,'[["530100","昆明市"],["530300","曲靖市"],["530400","玉溪市"],["530500","保山市"],["530600","昭通市"],["530700","丽江市"],["530800","普洱市"],["530900","临沧市"],["532300","楚雄彝族自治州"],["532500","红河哈尼族彝族自治州"],["532600","文山壮族苗族自治州"],["532800","西双版纳傣族自治州"],["532900","大理白族自治州"],["533100","德宏傣族景颇族自治州"],["533300","怒江傈僳族自治州"],["533400","迪庆藏族自治州"]]'::jsonb),
  ('540000','西藏自治区',25,'[["540100","拉萨市"],["540200","日喀则市"],["540300","昌都市"],["540400","林芝市"],["540500","山南市"],["540600","那曲市"],["542500","阿里地区"]]'::jsonb),
  ('610000','陕西省',26,'[["610100","西安市"],["610200","铜川市"],["610300","宝鸡市"],["610400","咸阳市"],["610500","渭南市"],["610600","延安市"],["610700","汉中市"],["610800","榆林市"],["610900","安康市"],["611000","商洛市"]]'::jsonb),
  ('620000','甘肃省',27,'[["620100","兰州市"],["620200","嘉峪关市"],["620300","金昌市"],["620400","白银市"],["620500","天水市"],["620600","武威市"],["620700","张掖市"],["620800","平凉市"],["620900","酒泉市"],["621000","庆阳市"],["621100","定西市"],["621200","陇南市"],["622900","临夏回族自治州"],["623000","甘南藏族自治州"]]'::jsonb),
  ('630000','青海省',28,'[["630100","西宁市"],["630200","海东市"],["632200","海北藏族自治州"],["632300","黄南藏族自治州"],["632500","海南藏族自治州"],["632600","果洛藏族自治州"],["632700","玉树藏族自治州"],["632800","海西蒙古族藏族自治州"]]'::jsonb),
  ('640000','宁夏回族自治区',29,'[["640100","银川市"],["640200","石嘴山市"],["640300","吴忠市"],["640400","固原市"],["640500","中卫市"]]'::jsonb),
  ('650000','新疆维吾尔自治区',30,'[["650100","乌鲁木齐市"],["650200","克拉玛依市"],["650400","吐鲁番市"],["650500","哈密市"],["652300","昌吉回族自治州"],["652700","博尔塔拉蒙古自治州"],["652800","巴音郭楞蒙古自治州"],["652900","阿克苏地区"],["653000","克孜勒苏柯尔克孜自治州"],["653100","喀什地区"],["653200","和田地区"],["654000","伊犁哈萨克自治州"],["654200","塔城地区"],["654300","阿勒泰地区"],["659001","石河子市"],["659002","阿拉尔市"],["659003","图木舒克市"],["659004","五家渠市"],["659005","北屯市"],["659006","铁门关市"],["659007","双河市"],["659008","可克达拉市"],["659009","昆玉市"],["659010","胡杨河市"],["659011","新星市"],["659012","白杨市"]]'::jsonb),
  ('710000','台湾省',31,'[["710100","台北市"],["710200","高雄市"],["710300","台南市"],["710400","台中市"],["710500","金门县"],["710600","南投县"],["710700","基隆市"],["710800","新竹市"],["710900","嘉义市"],["711100","新北市"],["711200","宜兰县"],["711300","新竹县"],["711400","桃园市"],["711500","苗栗县"],["711700","彰化县"],["711900","嘉义县"],["712100","云林县"],["712400","屏东县"],["712500","台东县"],["712600","花莲县"],["712700","澎湖县"],["712800","连江县"]]'::jsonb),
  ('810000','香港特别行政区',32,'[["810000","香港特别行政区"]]'::jsonb),
  ('820000','澳门特别行政区',33,'[["820000","澳门特别行政区"]]'::jsonb)
) p(id,province,ord,cities)
cross join lateral jsonb_array_elements(p.cities) with ordinality c(item,ord);

create function fishing_private.dictionary_list() returns jsonb
language sql stable security definer set search_path='' as $$
  with access as (
    select exists(select from fishing_private.site_owners where user_id=auth.uid())
      and fishing_private.account_active() as owner
  )
  select coalesce(jsonb_agg(jsonb_build_object('code',t.code,'name',t.name,
    'editable',t.editable,'options',(
      select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('value',d.value,'label',d.label,
        'sort',d.sort,'status',d.status,'version',d.version,'parentId',d.parent_id,'parentName',d.parent_name))
        order by d.sort,d.value),'[]'::jsonb)
      from fishing_private.dictionary d where d.code=t.code and (d.status='1' or (select owner from access))
    )) order by t.sort),'[]'::jsonb) from fishing_private.dict_type t
$$;
create function public.fishing_dictionaries() returns jsonb
language sql stable security invoker set search_path='' as $$
  select fishing_private.dictionary_list()
$$;
revoke all on function fishing_private.dictionary_list(),public.fishing_dictionaries() from public;
grant execute on function fishing_private.dictionary_list(),public.fishing_dictionaries() to anon,authenticated;

-- Free text presets are stored as names by the mobile app. Their value is
-- immutable. Retire an option without rewriting anyone's history.
create function fishing_private.save_option(input jsonb) returns jsonb
language plpgsql set search_path='' as $$
declare
  k text:=input->>'code'; v text:=btrim(input->>'value'); pos int:=(input->>'sort')::int;
  enabled text:=input->>'status'; rev int:=(input->>'version')::int;
  rid uuid:=(input->>'request_id')::uuid; note text:=btrim(input->>'reason');
  previous fishing_private.dictionary; target_key text:=k||':'||v;
begin
  if not exists(select from fishing_private.site_owners where user_id=auth.uid())
    or not exists(select from fishing_private.dict_type where code=k and editable)
    then raise exception 'FORBIDDEN'; end if;
  if rid is null or rev is null or coalesce(length(note),0) not between 1 and 500
    or coalesce(length(v),0) not between 1 and 30 or v~'[[:cntrl:]]'
    or (k not in ('spotFee','waterType','experienceTopic') and v~'[、,，;；]')
    or coalesce(enabled,'') not in ('0','1') or coalesce(pos,-1) not between 0 and 9999
    then raise exception 'INVALID_INPUT'; end if;
  perform pg_advisory_xact_lock(hashtextextended('dict:'||k,0));
  if exists(select from fishing_private.console_actions where request_id=rid and actor=auth.uid()
    and section='dictionaries' and target=target_key and decision='save_option' and reason=note)
    then return jsonb_build_object('ok',true);end if;
  select * into previous from fishing_private.dictionary where code=k and value=v for update;
  if rev<>coalesce(previous.version,0) then raise exception 'REVIEW_CONFLICT'; end if;
  if enabled='0' and not exists(select from fishing_private.dictionary where code=k and value<>v and status='1')
    then raise exception 'LAST_OPTION'; end if;
  insert into fishing_private.dictionary(code,value,label,status,sort)
    values(k,v,v,enabled,pos)
    on conflict(code,value) do update set status=excluded.status,sort=excluded.sort,version=previous.version+1;
  insert into fishing_private.console_actions(request_id,actor,section,target,decision,reason,before_state)
    values(rid,auth.uid(),'dictionaries',target_key,'save_option',note,
      case previous.status when '1' then 'enabled' when '0' then 'disabled' else 'new' end);
  return jsonb_build_object('ok',true);
end $$;
revoke all on function fishing_private.save_option(jsonb) from public,anon,authenticated;

do $console$
declare body text:=pg_get_functiondef('fishing_private.console_api(text,jsonb)'::regprocedure);
begin
  if position('if action=''session'' then' in body)=0 then raise exception 'Missing owner gate';end if;
  body:=replace(body,$a$if action='session' then$a$,$b$if action='save_option' and owner_access then
    return fishing_private.save_option(payload);
  end if;
  if action='session' then$b$);
  body:=replace(body,$a$not in ('users','settings')$a$,$b$not in ('users','settings','dictionaries')$b$);
  body:=replace(body,$a$item.kind in ('users','settings')$a$,$b$item.kind in ('users','settings','dictionaries')$b$);
  body:=replace(body,$a$when a.section='settings' then '社区评论'$a$,
    $b$when a.section='dictionaries' then a.target when a.section='settings' then '社区评论'$b$);
  execute body;
  body:=pg_get_viewdef('fishing_private.console_catalog'::regclass,true);
  if position('钓友管理' in body)=0 then raise exception 'Missing history';end if;
  execute 'create or replace view fishing_private.console_catalog as '||
    replace(body,$a$WHEN 'users'::text THEN '钓友管理'::text$a$,
      $b$WHEN 'dictionaries'::text THEN '业务字典'::text WHEN 'users'::text THEN '钓友管理'::text$b$);
end $console$;
