# JLPT Review

Thư viện webslide học Kanji và ôn ngữ pháp tiếng Nhật. [Mở website trên GitHub Pages](https://mjota666.github.io/JLPT-review/).

## Chạy trên máy

Chạy `python -m http.server 4173 --directory dist`, rồi mở [localhost:4173](http://localhost:4173/).

Dùng nút Tiếp, phím mũi tên, Page Up/Down hoặc vuốt ngang để chuyển từng ý. Phím Home về đầu bài, End đến cuối bài.

## Thêm bài học

1. Tạo một trang trong `dist/lessons/` theo mẫu của bài hiện có. Mỗi `section.slide` là một slide. Thêm `data-step` vào từng nhóm nội dung cần hiện sau một lần bấm.
2. Thêm liên kết và mô tả bài mới vào danh mục trong `dist/index.html`. Các trang dùng chung `dist/player.js` và `dist/styles.css`.
3. Đẩy thay đổi lên `main` để GitHub Actions cập nhật GitHub Pages.

Bài Thể bị động tham khảo [Riki Nihongo](https://riki.edu.vn/goc-chia-se/chia-the-bi-dong-tieng-nhat/).

## Tự học N3

Mở [Bài 1 và 2](https://mjota666.github.io/JLPT-review/n3.html). Dữ liệu trong `dist/n3-data.js` gồm 4 nhóm, mỗi nhóm 10 câu. `choice` chọn một đáp án, `fill` nhập tiếng Nhật, `order` ghép các cụm và `write` tự đối chiếu với câu mẫu. Dùng `variants` cho các đáp án tương đương. Chạy `node tests/n3.test.mjs` để kiểm tra dữ liệu.

Đáp án công khai. Trình duyệt lưu tiến độ trên thiết bị và không gửi bài cho giáo viên. Chọn **Xem kết quả** rồi **Làm lại từ đầu** để xóa bài đang lưu.

## Bài tập Irodori

Bản thử bài 5 mở ở `/homework/`. Nội dung và đáp án nằm trong `dist/homework/irodori-05.js`. Mỗi ô có `id` và một tag ổn định dùng để chọn giao diện và cách chấm.

- `particle` và `phrase` dùng ô điền trong hội thoại.
- `sentence` dùng ô nhập câu tiếng Nhật.
- `multi-select` chấm theo tập lựa chọn, không phụ thuộc thứ tự.
- `table-response` kèm bảng làm dữ kiện. Với `review: true`, câu chưa khớp đáp án mẫu được đánh dấu cần đối chiếu.

Chạy `node tests/homework.test.mjs` để kiểm tra dữ liệu và cách chấm. Bản thử chấm đáp án văn bản và lựa chọn, rồi lưu bản nháp trên trình duyệt.

## Thêm bài Kanji

1. Tạo một tệp JSON theo mẫu `dist/lessons/kanji-data/06a.json`, với 8 chữ theo thứ tự tài liệu. Mỗi từ có dạng `[loại, từ, hiragana, nghĩa]`. Loại âm là `on`, `kun` hoặc `special`, xét theo chữ đang học.
2. Điền `flashcards` bằng các từ đã dạy. Mỗi mục trong `sentences` gồm câu bằng hiragana, bản dịch tiếng Việt và danh sách cặp `[vai trò, cụm tiếng Nhật]`. Trình chiếu ghép các cụm thành câu và hiện nhãn sau bản dịch.
3. Thêm liên kết `./lessons/kanji.html?lesson=<mã-bài>` vào danh mục Kanji. Mã bài phải khớp tên tệp, bỏ đuôi `.json`. Xem thử mục lục, phần hiện đáp án và các câu trước khi đẩy lên `main`.

Bài 6A dùng thứ tự, từ và thẻ ôn từ phần đầu của bản trình chiếu Kanji bài 6 do người dùng cung cấp. Một số câu luyện đọc được rút gọn cho người mới học.
