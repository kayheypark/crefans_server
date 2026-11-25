import {sensitiveFeedId} from '../platform/category-catalog';
import { Injectable, BadRequestException } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { AuthService } from "../auth/auth.service";
import { S3Service } from "../media/s3.service";
import { UpdateUserProfileDto } from "./dto/user.dto";
import { CreatorApplicationDto } from "./dto/creator-application.dto";
import { MediaStreamUtil } from "../common/utils/media-stream.util";
import { MembershipAccessService } from "../common/services/membership-access.service";

@Injectable()
export class UserService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly authService: AuthService,
    private readonly s3Service: S3Service,
    private readonly membershipAccessService: MembershipAccessService
  ) {}

  async getUserProfileByHandle(handle: string, viewerId?: string) {
    // Cognito에서 핸들로 사용자 찾기
    const cognitoUser = await this.authService.getUserByHandle(handle);

    if (!cognitoUser) {
      throw new Error("사용자를 찾을 수 없습니다.");
    }

    // 프로필 정보 조회
    const userProfile = await this.prisma.userProfile.findUnique({
      where: { user_id: cognitoUser.Username },
    });

    // 크리에이터 정보 조회 (카테고리 정보 포함)
    const creator = await this.prisma.creator.findUnique({
      where: { user_id: cognitoUser.Username },
      include: {
        category: {
          select: {
            id: true,
            name: true,
            description: true,
            color_code: true,
            icon: true,
            sort_order: true,
          },
        },
      },
    });

    // 크리에이터인 경우 멤버십 아이템 조회
    const membershipItems = creator ? await this.prisma.membershipItem.findMany({
      where: {
        creator_id: cognitoUser.Username,
        is_active: true,
        is_deleted: false
      },
      orderBy: {
        level: 'asc'
      },
      select: {
        id: true,
        name: true,
        description: true,
        benefits: true,
        level: true,
        price: true,
        billing_unit: true,
        billing_period: true,
        trial_unit: true,
        trial_period: true,
        is_active: true,
        created_at: true
      }
    }) : [];

    // 통계 정보 계산 - 직접 cognitoUser.Username으로 조회
    const postsCount = await this.prisma.posting.count({
      where: {
        user_sub: cognitoUser.Username,
        is_deleted: false,
      },
    });

    // 미디어 카운트 (향후 구현)
    const mediaCount = 0; // TODO: 실제 미디어 테이블에서 계산

    // 팔로워/팔로잉 수, 팔로우 상태, 구독 상태 계산
    const [followersCount, followingCount, followStatus, subscriptionStatus] = await Promise.all([
      this.prisma.userFollow.count({
        where: {
          following_id: cognitoUser.Username,
          deleted_at: null,
        },
      }),
      this.prisma.userFollow.count({
        where: {
          follower_id: cognitoUser.Username,
          deleted_at: null,
        },
      }),
      // 뷰어의 팔로우 상태 확인 (로그인한 경우만)
      viewerId
        ? this.prisma.userFollow.findFirst({
            where: {
              follower_id: viewerId,
              following_id: cognitoUser.Username,
              deleted_at: null,
            },
          })
        : null,
      // 뷰어의 구독 상태 확인 (로그인한 경우이면서 크리에이터인 경우만)
      viewerId && creator
        ? this.membershipAccessService.checkUserSubscriptionToCreator(viewerId, cognitoUser.Username)
        : Promise.resolve({ hasSubscription: false, subscribedMembershipIds: [] }),
    ]);

    return {
      id: cognitoUser.Username,
      handle:
        cognitoUser.Attributes.find(
          (attr) => attr.Name === "preferred_username"
        )?.Value || handle,
      name:
        cognitoUser.Attributes.find((attr) => attr.Name === "nickname")
          ?.Value || handle,
      avatar:
        cognitoUser.Attributes.find((attr) => attr.Name === "picture")?.Value ||
        "/profile-90.png",
      bio: userProfile?.bio || "소개글을 준비중입니다",
      isCreator: !!creator,
      isVerified: false, // TODO: Creator 모델에 is_verified 필드 추가 필요
      followersCount,
      followingCount,
      postsCount,
      mediaCount,
      userSub: cognitoUser.Username, // 팔로우 API를 위한 userSub 추가
      isFollowing: !!followStatus, // 뷰어의 팔로우 상태
      category: creator?.category || null, // 크리에이터 카테고리 정보 추가
      membershipItems, // 멤버십 아이템 추가
      // 구독 상태 정보 추가
      hasSubscription: subscriptionStatus.hasSubscription,
      subscribedMembershipIds: subscriptionStatus.subscribedMembershipIds,
    };
  }

  async updateUserProfile(
    user_id: string,
    updateUserProfileDto: UpdateUserProfileDto
  ) {
    const { bio } = updateUserProfileDto;

    return this.prisma.userProfile.upsert({
      where: { user_id },
      update: { bio },
      create: { user_id, bio },
    });
  }

  async checkNicknameAvailability(nickname: string): Promise<boolean> {
    return await this.authService.checkNicknameAvailability(nickname);
  }

  async getUserPosts(
    handle: string,
    cursor?: string,
    limit: number = 20,
    viewerId?: string
  ) {
    const cognitoUser = await this.authService.getUserByHandle(handle);

    if (!cognitoUser) {
      return {
        posts: [],
        nextCursor: null,
        hasMore: false,
      };
    }

    const userId = cognitoUser.Username;

    // Cursor 조건 설정 - Creator 테이블을 거치지 않고 직접 user_sub으로 조회
    const whereCondition: any = {
      user_sub: userId,
      is_deleted: false, // deleted_at 대신 is_deleted 사용
    };

    if (cursor) {
      whereCondition.created_at = {
        lt: new Date(cursor),
      };
    }

    // limit + 1을 가져와서 다음 페이지가 있는지 확인
    const posts = await this.prisma.posting.findMany({
      where: whereCondition,
      orderBy: { created_at: "desc" },
      take: limit + 1,
      include: {
        medias: {
          where: { is_deleted: false },
          orderBy: { sort_order: "asc" },
          include: {
            media: {
              select: {
                id: true,
                file_name: true,
                s3_upload_key: true,
                type: true,
                processing_status: true,
                thumbnail_urls: true,
              },
            },
          },
        },
      },
    });

    // 다음 페이지가 있는지 확인
    const hasMore = posts.length > limit;
    const actualPosts = hasMore ? posts.slice(0, limit) : posts;

    // 다음 cursor 설정 (마지막 포스트의 created_at)
    const nextCursor =
      hasMore && actualPosts.length > 0
        ? actualPosts[actualPosts.length - 1].created_at.toISOString()
        : null;

    // Creator 정보 조회 (응답 데이터 구성용)
    const creator = await this.prisma.creator.findUnique({
      where: { user_id: userId },
    });

    // 구독 정보 조회 (viewerId가 있는 경우만)
    const subscriptions = viewerId
      ? await this.prisma.subscription.findMany({
          where: {
            subscriber_id: viewerId,
            status: "ONGOING",
            membership_item: {
              creator_id: userId,
              is_active: true,
              is_deleted: false,
            },
          },
          include: {
            membership_item: true,
          },
        })
      : [];

    // 미디어 URL들을 signed URL로 변환하고 접근 권한에 따라 데이터 필터링
    const postsWithSignedUrls = await Promise.all(
      actualPosts.map(async (post) => {
        // 멤버십 게시물인지 확인
        const isMembershipPost = post.is_membership;

        // 접근 권한 확인
        let hasAccess = true;
        if (isMembershipPost) {
          // 작성자 본인인지 확인
          const isOwner = viewerId === userId;

          // 구독 중인지 확인
          const hasSubscription = subscriptions.some(
            (sub) => sub.membership_item.level <= (post.membership_level || 1)
          );

          hasAccess = isOwner || hasSubscription;
        }

        // 접근 권한이 없는 경우 제한된 데이터만 반환
        if (isMembershipPost && !hasAccess) {
          return {
            id: post.id,
            title: post.title,
            content: "", // 내용 숨김
            createdAt: post.created_at.toISOString(), // camelCase로 변경
            isMembershipOnly: true, // camelCase로 변경
            isGotMembership: false, // 피드 API와 통일
            allowComments: post.allow_comments ?? true, // 피드 API와 통일
            membershipLevel: post.membership_level,
            allowIndividualPurchase: post.allow_individual_purchase,
            individualPurchasePrice: post.individual_purchase_price
              ? Number(post.individual_purchase_price)
              : undefined,
            images: [], // 피드 API와 통일
            media: [], // 미디어 숨김
            textLength: post.content?.length || 0,
            imageCount:
              post.medias?.filter((pm) => pm.media.type === "IMAGE").length ||
              0,
            videoCount:
              post.medias?.filter((pm) => pm.media.type === "VIDEO").length ||
              0,
            commentCount: 0, // 피드 API와 통일
            likeCount: 0, // 피드 API와 통일
            isLiked: false, // 피드 API와 통일
            hasAccess: false, // 접근 권한 없음을 명시
            creator: {
              id: cognitoUser.Username, // 피드 API와 통일
              handle:
                cognitoUser.Attributes.find(
                  (attr) => attr.Name === "preferred_username"
                )?.Value || handle,
              name:
                cognitoUser.Attributes.find((attr) => attr.Name === "nickname")
                  ?.Value || handle,
              avatar:
                cognitoUser.Attributes.find((attr) => attr.Name === "picture")
                  ?.Value || "/profile-90.png",
            },
          };
        }

        // 접근 권한이 있는 경우 전체 데이터 반환 - 타입별 프록시 사용
        const mediaWithStreamUrls = post.medias.map((pm) => {
          const streamUrl = MediaStreamUtil.getTypedStreamUrl(
            pm.media.id,
            pm.media.type === 'VIDEO' ? 'video' : 'image'
          );

          // 미디어 타입에 따라 적절한 썸네일 프록시 변환
          let thumbnailUrls;

          if (pm.media.type === 'VIDEO') {
            thumbnailUrls = MediaStreamUtil.convertVideoThumbnailsToStreamProxy(
              pm.media.id,
              pm.media.thumbnail_urls
            );
          } else if (pm.media.type === 'IMAGE') {
            thumbnailUrls = MediaStreamUtil.convertImageThumbnailsToStreamProxy(
              pm.media.id,
              pm.media.thumbnail_urls
            );
          } else {
            // 지원하지 않는 미디어 타입
            throw new BadRequestException(`Unsupported media type: ${pm.media.type}`);
          }

          return {
            id: pm.media.id,
            type: pm.media.type,
            fileName: pm.media.file_name,
            mediaUrl: streamUrl,
            processingStatus: pm.media.processing_status,
            thumbnailUrls,
          };
        });

        return {
          id: post.id,
          title: post.title,
          content: post.content,
          createdAt: post.created_at.toISOString(), // camelCase로 변경
          isMembershipOnly: post.is_membership, // camelCase로 변경
          isGotMembership: true, // 피드 API와 통일
          allowComments: post.allow_comments ?? true, // 피드 API와 통일
          membershipLevel: post.membership_level,
          allowIndividualPurchase: post.allow_individual_purchase,
          individualPurchasePrice: post.individual_purchase_price
            ? Number(post.individual_purchase_price)
            : undefined,
          images: [], // 피드 API와 통일 (빈 배열로 초기화)
          media: mediaWithStreamUrls,
          textLength: post.content?.length || 0,
          imageCount:
            post.medias?.filter((pm) => pm.media.type === "IMAGE").length || 0,
          videoCount:
            post.medias?.filter((pm) => pm.media.type === "VIDEO").length || 0,
          commentCount: 0, // 피드 API와 통일 (향후 구현)
          likeCount: 0, // 피드 API와 통일 (향후 구현)
          isLiked: false, // 피드 API와 통일 (향후 구현)
          hasAccess: true, // 접근 권한 있음을 명시
          creator: {
            id: cognitoUser.Username, // 피드 API와 통일
            handle:
              cognitoUser.Attributes.find(
                (attr) => attr.Name === "preferred_username"
              )?.Value || handle,
            name:
              cognitoUser.Attributes.find((attr) => attr.Name === "nickname")
                ?.Value || handle,
            avatar:
              cognitoUser.Attributes.find((attr) => attr.Name === "picture")
                ?.Value || "/profile-90.png",
          },
        };
      })
    );

    return {
      posts: postsWithSignedUrls,
      nextCursor,
      hasMore,
    };
  }

  async getCreatorCategories() {
    return await this.prisma.creatorCategory.findMany({
      where: {
        id: {not:sensitiveFeedId},
        is_active: true,
        is_deleted: false,
      },
      orderBy: {
        sort_order: "asc",
      },
      select: {
        id: true,
        name: true,
        description: true,
        color_code: true,
        icon: true,
        sort_order: true,
      },
    });
  }

  async becomeCreator(
    user_id: string,
    creatorApplicationDto: CreatorApplicationDto
  ) {
    // 이미 크리에이터인지 확인
    const existingCreator = await this.prisma.creator.findUnique({
      where: { user_id },
    });

    if (existingCreator) {
      throw new Error("이미 크리에이터로 등록되어 있습니다.");
    }

    // 카테고리 유효성 검사
    const category = await this.prisma.creatorCategory.findUnique({
      where: {
        id: creatorApplicationDto.category_id,
      },
    });

    if (!category || category.id===sensitiveFeedId || !category.is_active || category.is_deleted) {
      throw new Error("유효하지 않은 카테고리입니다.");
    }

    // Creator 테이블에 추가
    const creator = await this.prisma.creator.create({
      data: {
        user_id,
        category_id: creatorApplicationDto.category_id,
      },
      include: {
        category: true,
      },
    });

    return creator;
  }

  async isCreator(user_id: string): Promise<boolean> {
    const creator = await this.prisma.creator.findUnique({
      where: { user_id },
    });

    return !!creator;
  }

}
