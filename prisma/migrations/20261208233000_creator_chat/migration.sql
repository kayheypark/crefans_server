CREATE TABLE creator_chat_aliases (
 id VARCHAR(36) NOT NULL PRIMARY KEY,
 creator_id VARCHAR(191) NOT NULL,
 token_hash VARCHAR(64) NOT NULL,
 nickname VARCHAR(32) NOT NULL,
 UNIQUE INDEX creator_chat_aliases_creator_id_token_hash_key (creator_id,token_hash),
 UNIQUE INDEX creator_chat_aliases_creator_id_nickname_key (creator_id,nickname)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE TABLE creator_chat_messages (
 id VARCHAR(36) NOT NULL PRIMARY KEY,
 creator_id VARCHAR(191) NOT NULL,
 nickname VARCHAR(32) NOT NULL,
 is_creator BOOLEAN NOT NULL DEFAULT false,
 body VARCHAR(300) NOT NULL,
 created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 is_deleted BOOLEAN NOT NULL DEFAULT false,
 INDEX creator_chat_messages_room_time (creator_id,is_deleted,created_at,id)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
