# Điều tra nút mặt cười theo lịch sử repo

- `d8ef9d8`: tắt rule `force.js`, bật rule `force1.js` để thử cấu hình cộng đồng.
- `9a5a2fb`: comment rule `force1.js`, khi đó cả hai rule Remote Config đều tắt.
- `266ca3b`: bật lại `force.js`, giữ `force1.js` tắt.
- `902789d`: comment các gate filter trong object đầu tiên, nhưng một `Object.assign` phía sau vẫn bật các gate đó. Không đủ cơ sở nói riêng thay đổi comment này tắt nút ở output cuối.

`force1.js` đặt `obj.state = "UPDATE"` ngay sau parse JSON. `force.js` trước bản sửa giữ nguyên `state` gốc. Firebase iOS `RCNConfigContent.m`, hàm `updateConfigContentWithResponse`, thoát sớm với `NO_CHANGE`, `EMPTY_CONFIG`, `NO_TEMPLATE`; chỉ đọc `entries` trong nhánh `UPDATE`. Vì vậy entries có `showFilterButton: true` chưa chứng minh SDK nhận cấu hình.

Bản sửa đặt `UPDATE` khi hook thực sự sửa entries, giữ các nút filter đang bật, sửa cú pháp MITM thành `%APPEND% hostname`, và đưa script cấu hình vào cùng image backend. Module sử dụng URL có version `rc-smiley-v3` để tải lại script. Báo cáo `/locket-photobooth-status` có mục `remoteConfig`: phiên bản hook, thời gian, state trước/sau và các cờ hiển thị. Không thu thập token, URL ảnh hay nội dung ảnh.

Đã kiểm tra local với response `NO_CHANGE`, `EMPTY_CONFIG`, `UPDATE`; 16 test Node và 10 test Python đạt. Không có iPhone trong môi trường này; chưa biết request Remote Config có đến hook trên thiết bị hay app đã activate cấu hình chưa. Firebase có cache trong SDK, nên đóng/mở app không bảo đảm có request fetch mới.

Nguồn: [commit tắt rule](https://github.com/nguyenloi2003/locket_module/commit/9a5a2fbe6a1af4a3fc6a8401a292eb047c7d4dc1), [commit bật force.js](https://github.com/nguyenloi2003/locket_module/commit/266ca3bcb6fccbce66d3d0f81929fb519929a16f), [Firebase iOS SDK](https://github.com/firebase/firebase-ios-sdk/blob/main/FirebaseRemoteConfig/Sources/RCNConfigContent.m).
