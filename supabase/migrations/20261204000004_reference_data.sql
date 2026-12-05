-- Reference data only (categories and settings). No offers are seeded.
insert into public.deal_categories(slug,name,name_hi,kind,icon,hashtag,sort_order) values
 ('free-subscriptions','Free Subscriptions','मुफ़्त सब्सक्रिप्शन','subscription','🎁','#FreeSubscription',10),
 ('ai-tools','Free AI Tools','मुफ़्त AI टूल्स','ai_tool','🤖','#AITools',20),
 ('free-courses','Free Courses','मुफ़्त कोर्स','course','🎓','#FreeCourse',30),
 ('free-certificates','Free Certificates','मुफ़्त सर्टिफ़िकेट','course','📜','#FreeCertificate',40),
 ('free-software','Free Software','मुफ़्त सॉफ़्टवेयर','general','💿','#FreeSoftware',50),
 ('student-offers','Student Offers','स्टूडेंट ऑफ़र','student','🎒','#StudentOffer',60),
 ('amazon-deals','Amazon Deals','अमेज़न डील्स','shopping','📦','#AmazonDeals',70),
 ('flipkart-deals','Flipkart Deals','फ्लिपकार्ट डील्स','shopping','🛒','#FlipkartDeals',80),
 ('shopping-discounts','Shopping Discounts','शॉपिंग छूट','shopping','🛍️','#ShoppingDeals',90),
 ('coupons','Coupons & Promo Codes','कूपन और प्रोमो कोड','coupon','🎟️','#Coupons',100),
 ('cashback','Cashback Offers','कैशबैक ऑफ़र','coupon','💸','#Cashback',110),
 ('bank-offers','Bank Offers','बैंक ऑफ़र','coupon','🏦','#BankOffer',120),
 ('mobile-laptop','Mobile & Laptop Deals','मोबाइल और लैपटॉप डील्स','shopping','💻','#TechDeals',130),
 ('cloud-hosting','Cloud & Hosting','क्लाउड और होस्टिंग','general','☁️','#CloudOffer',140),
 ('limited-time','Limited-Time Offers','सीमित समय के ऑफ़र','general','⏳','#LimitedTime',150),
 ('bogo','Buy 1 Get 1','एक खरीदें एक पाएँ','shopping','✌️','#BOGO',160)
on conflict (slug) do nothing;

insert into public.site_settings(key,value,is_public) values
 ('site', '{"name":"DealKhoj","tagline":"Verified deals, free courses and offers","tagline_hi":"जाँचे हुए डील्स, मुफ़्त कोर्स और ऑफ़र","telegram_url":"https://t.me/deal_khoj","contact_email":""}', true),
 ('seo', '{"home_title":"DealKhoj - Free Courses, AI Tools, Subscriptions and Shopping Deals","home_description":"Discover reviewed free courses, AI tools, subscriptions, coupons and shopping deals in Hindi and English.","google_verification":""}', true),
 ('monetization', '{"affiliate_disclosure":"Some links are affiliate links. DealKhoj may earn a commission at no extra cost to you.","adsense_client":""}', true),
 ('telegram', '{"auto_publish":true,"extra_hashtags":"#DealKhoj"}', false),
 ('automation', '{"auto_hindi":false,"max_new_per_source":5,"max_articles_per_run":3}', false)
on conflict (key) do nothing;
