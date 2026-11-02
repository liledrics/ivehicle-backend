-- R2: trạng thái điều đội. Giá trị mới chỉ dùng được sau khi migration này commit, nên các ràng buộc dùng chúng nằm ở 0004.
ALTER TYPE job_status ADD VALUE 'matching';
ALTER TYPE job_status ADD VALUE 'awaiting_dispatch_consent';
ALTER TYPE job_status ADD VALUE 'confirming_team';
