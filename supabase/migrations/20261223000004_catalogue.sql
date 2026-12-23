-- Starting configuration. No customers, orders or money: only names the owner can edit.
-- Prices start at 0 on purpose. Reception cannot sell a service until the owner sets its price.
insert into settings(id) values (1);

insert into order_statuses(key, name_ku, name_ar, name_en, kind, color, sort, is_system) values
('received','وەرگیرا','تم الاستلام','Received','open','#64748b',10,true),
('inspection','پشکنین','الفحص','Inspection','open','#7c6f9c',20,true),
('washing','شۆردن','الغسيل','Washing','open','#2f7fb5',30,true),
('dry_cleaning','وشکە شۆردن','التنظيف الجاف','Dry cleaning','open','#3a6ea5',40,true),
('ironing','ئوتووکردن','الكي','Ironing','open','#b7791f',50,true),
('quality','کۆنتڕۆڵی جۆری','مراقبة الجودة','Quality control','open','#8a6d3b',60,true),
('ready','ئامادەیە بۆ وەرگرتن','جاهز للاستلام','Ready for pickup','ready','#0f7a52',70,true),
('out_for_delivery','لە ڕێگەی گەیاندندایە','قيد التوصيل','Out for delivery','out','#b45309',80,true),
('delivered','ڕادەست کرا','تم التسليم','Delivered','delivered','#14532d',90,true),
('cancelled','هەڵوەشێنرایەوە','ملغى','Cancelled','cancelled','#b42318',100,true);

insert into garments(name_ku, name_ar, name_en, sort) values
('کراس','قميص','Shirt',10),('پانتۆڵ','بنطال','Trousers',20),('قات','بدلة','Suit',30),('چاکەت','جاكيت','Jacket',40),('قەمسەڵە','معطف','Coat',50),
('فستان','فستان','Dress',60),('جلی کوردی پیاوانە','زي كردي رجالي','Kurdish menswear',70),('جلی کوردی ژنانە','زي كردي نسائي','Kurdish womenswear',80),
('عەبا','عباءة','Abaya',90),('دشداشە','دشداشة','Dishdasha',100),('تیشێرت','تيشيرت','T-shirt',110),('بەتانی','بطانية','Blanket',120),
('پەردە','ستارة','Curtain',130),('فەرش','سجادة','Carpet',140),('چەرچەف','شرشف','Bed sheet',150);

insert into services(name_ku, name_ar, name_en, category, processing_hours, sort) values
('شۆردن','غسيل','Washing','wash',24,10),('شۆردن و ئوتوو','غسيل وكي','Wash & iron','wash',48,20),('وشکە شۆردن','تنظيف جاف','Dry cleaning','dry_clean',72,30),
('ئوتووکردن','كي','Ironing','iron',24,40),('ئوتووی هەڵم','كي بالبخار','Steam ironing','steam_iron',24,50),
('شۆردنی بەتانی','غسيل البطانيات','Blanket washing','household',72,60),('پاککردنەوەی پەردە','تنظيف الستائر','Curtain cleaning','household',72,70),
('پاککردنەوەی فەرش','تنظيف السجاد','Carpet cleaning','household',96,80),('چاودێری تایبەتی جل','عناية خاصة بالملابس','Special garment care','special',96,90);

insert into message_templates(key, lang, body, wa_params) values
('order_received','ku','بەڕێز {customer}، داواکارییەکەتان بە ژمارە {order_no} وەرگیرا. کۆی گشتی: {total}، ماوە: {balance}. کاتی چاوەڕوانکراوی تەواوبوون: {due}. سوپاس بۆ متمانەتان. {business}','{customer,order_no,total,balance,due}'),
('order_received','ar','عزيزنا {customer}، تم استلام طلبكم رقم {order_no}. المجموع: {total}، المتبقي: {balance}. موعد الإنجاز المتوقع: {due}. شكراً لثقتكم. {business}','{customer,order_no,total,balance,due}'),
('order_received','en','Dear {customer}, we have received your order {order_no}. Total: {total}, remaining: {balance}. Expected completion: {due}. Thank you for your trust. {business}','{customer,order_no,total,balance,due}'),
('order_ready','ku','بەڕێز {customer}، جلەکانتان ئامادەن بۆ وەرگرتن. ژمارەی داواکاری: {order_no}، بڕی ماوە: {balance}. سوپاس بۆ متمانەتان. {business}','{customer,order_no,balance}'),
('order_ready','ar','عزيزنا {customer}، ملابسكم جاهزة للاستلام. رقم الطلب: {order_no}، المبلغ المتبقي: {balance}. شكراً لثقتكم. {business}','{customer,order_no,balance}'),
('order_ready','en','Dear {customer}, your clothes are ready for pickup. Order: {order_no}, remaining: {balance}. Thank you for your trust. {business}','{customer,order_no,balance}'),
('pickup_reminder','ku','بەڕێز {customer}، بیرتان دەخەینەوە کە جلەکانتان بە ژمارە {order_no} ئامادەن و چاوەڕێی وەرگرتنن. بڕی ماوە: {balance}. {business}','{customer,order_no,balance}'),
('pickup_reminder','ar','عزيزنا {customer}، نذكركم بأن ملابسكم للطلب رقم {order_no} جاهزة وبانتظار الاستلام. المتبقي: {balance}. {business}','{customer,order_no,balance}'),
('pickup_reminder','en','Dear {customer}, a reminder that order {order_no} is ready and waiting for you. Remaining: {balance}. {business}','{customer,order_no,balance}'),
('out_for_delivery','ku','بەڕێز {customer}، داواکارییەکەتان بە ژمارە {order_no} لە ڕێگەدایە بۆ لاتان. بڕی ماوە: {balance}. {business}','{customer,order_no,balance}'),
('out_for_delivery','ar','عزيزنا {customer}، طلبكم رقم {order_no} في الطريق إليكم. المتبقي: {balance}. {business}','{customer,order_no,balance}'),
('out_for_delivery','en','Dear {customer}, your order {order_no} is on its way to you. Remaining: {balance}. {business}','{customer,order_no,balance}'),
('delivered','ku','بەڕێز {customer}، داواکارییەکەتان بە ژمارە {order_no} ڕادەست کرا. سوپاس کە ئێمەتان هەڵبژارد. {business}','{customer,order_no}'),
('delivered','ar','عزيزنا {customer}، تم تسليم طلبكم رقم {order_no}. شكراً لاختياركم لنا. {business}','{customer,order_no}'),
('delivered','en','Dear {customer}, your order {order_no} has been delivered. Thank you for choosing us. {business}','{customer,order_no}'),
('payment_received','ku','بەڕێز {customer}، پارەکەتان بۆ داواکاری {order_no} وەرگیرا. کۆی دراو: {paid}، ماوە: {balance}. سوپاس. {business}','{customer,order_no,paid,balance}'),
('payment_received','ar','عزيزنا {customer}، تم استلام دفعتكم للطلب {order_no}. المدفوع: {paid}، المتبقي: {balance}. شكراً. {business}','{customer,order_no,paid,balance}'),
('payment_received','en','Dear {customer}, we received your payment for order {order_no}. Paid: {paid}, remaining: {balance}. Thank you. {business}','{customer,order_no,paid,balance}'),
('balance_reminder','ku','بەڕێز {customer}، بیرتان دەخەینەوە کە بڕی {debt} لەسەرتان ماوە. سوپاس بۆ هاوکاریتان. {business}','{customer,debt}'),
('balance_reminder','ar','عزيزنا {customer}، نود تذكيركم بوجود مبلغ متبقٍ قدره {debt}. شكراً لتعاونكم. {business}','{customer,debt}'),
('balance_reminder','en','Dear {customer}, a reminder that you have an outstanding balance of {debt}. Thank you. {business}','{customer,debt}'),
('receipt','ku','بەڕێز {customer}، ئەمە پسوولەی داواکاری {order_no}ە. کۆی گشتی: {total}، دراو: {paid}، ماوە: {balance}. {business}','{customer,order_no,total,paid,balance}'),
('receipt','ar','عزيزنا {customer}، هذا وصل الطلب {order_no}. المجموع: {total}، المدفوع: {paid}، المتبقي: {balance}. {business}','{customer,order_no,total,paid,balance}'),
('receipt','en','Dear {customer}, here is the receipt for order {order_no}. Total: {total}, paid: {paid}, remaining: {balance}. {business}','{customer,order_no,total,paid,balance}');
