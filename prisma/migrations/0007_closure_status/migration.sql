-- R4: chờ nghiệm thu và chưa thể phục vụ. Giá trị mới dùng ở 0008 trở đi.
ALTER TYPE job_status ADD VALUE 'awaiting_acceptance';
ALTER TYPE job_status ADD VALUE 'unfulfilled';
