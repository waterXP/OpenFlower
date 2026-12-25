import { Module, OnModuleInit, Logger } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { DatabaseService } from './database.service';
import { OpenFlowerDataSource } from './openflower-data-source';
@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      dataSourceFactory: async (options) => new OpenFlowerDataSource(options),
      useFactory: (config: ConfigService) => {
        // console.log(`config.get('database')`, config.get('database'));
        return config.get('database');
      },
      inject: [ConfigService],
    }),
  ],
  providers: [DatabaseService],
})
export class DatabaseModule implements OnModuleInit {
  constructor(private readonly connection: DataSource, private readonly config: ConfigService) {}
  private readonly logger = new Logger(DatabaseModule.name);
  onModuleInit(): void {
    const { database } = this.connection.options;
    this.logger.log(`Your MySQL database named ${database} has been connected`);
  }
}
