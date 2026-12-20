import { DEFAULT_AVATAR } from '@/common/constants/user.constant';
import { Check, Column, Entity, JoinColumn, OneToMany, OneToOne, Index } from 'typeorm';
import { BaseEntity } from 'src/common/entity/baseEntity';
import { CanvasEntity } from '../canvas/canvas.entity';
import { TeamEntity } from '../team/team.entity';

@Entity({ name: 'users' })
export class UserEntity extends BaseEntity {
  @Index('UQ_users_km_subject', { unique: true })
  @Column({ type: 'varchar', length: 64, nullable: true, select: false })
  kmSubject: string | null;

  @Column({ length: 12, comment: '用户昵称' })
  username: string;

  @Column({ length: 64, comment: '用户密码', nullable: true })
  password: string;

  @Column({ default: 1, comment: '用户状态' })
  status: number;

  @Column({ type: 'datetime', nullable: true })
  emailVerifiedAt: Date | null;

  @Index('UQ_users_google_subject', { unique: true })
  @Column({ type: 'varchar', length: 255, nullable: true })
  googleSubject: string | null;

  @Column({ type: 'int', default: 0 })
  sessionVersion: number;

  @Column({ type: 'varchar', length: 64, nullable: true, select: false })
  resetDigest: string | null;

  @Column({ type: 'datetime', nullable: true, select: false })
  resetExpiresAt: Date | null;

  @Column({ default: 1, comment: '用户性别' })
  sex: number;

  @Column({ length: 64, unique: true, comment: '用户邮箱' })
  email: string;

  @Index('UQ_users_phone_verified', { unique: true })
  @Column({ length: 64, nullable: true, comment: '用户手机号' })
  phone: string;

  @Column({
    length: 300,
    nullable: true,
    default: DEFAULT_AVATAR,
    comment: '用户头像',
  })
  avatar: string;

  @Column({
    length: 300,
    nullable: true,
    default: '',
    comment: '用户签名',
  })
  sign: string;

  @Column({ length: 64, default: '', comment: '注册IP', nullable: true })
  registerIp: string;

  @Column({ length: 64, default: '', comment: '最后一次登录IP', nullable: true })
  lastLoginIp: string;

  @Column({ length: 10, default: '', comment: '用户邀请码' })
  inviteCode: string;

  @Column({ length: 10, default: '', comment: '用户填写的别人的邀请码' })
  invitedBy: string;

  @Column({ length: 10, default: 'viewer', comment: '用户角色' })
  role: string;

  // Legacy payer identifier used only for WeChat JSAPI payment. Account operations must not read or write it.
  @Column({ length: 64, default: '', comment: '微信openId', nullable: true, select: false, insert: false, update: false })
  openId: string;

  @Column({ length: 64, comment: '用户注册来源', nullable: true })
  client: string;

  @Column({ length: 32, comment: '使用的激活码', nullable: true })
  activatedByCode: string;

  @Column({ comment: '用户邀请链接被点击次数', default: 0 })
  inviteLinkCount: number;

  @Column({ comment: '用户连续签到天数', default: 0 })
  consecutiveDays: number;

  @Column({ comment: '用户违规记录次数', default: 0 })
  violationCount: number;

  @OneToMany(() => CanvasEntity, (canvas) => canvas.user)
  canvas: CanvasEntity[];

  @OneToMany(() => TeamEntity, (team) => team.owner)
  teams: TeamEntity[];
}
