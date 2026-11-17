package com.jakob.medication;

public final class MedicationFollowupPolicyTest {
    public static void main(String[] args) {
        long ignoredAt=1794528000000L,minute=60000L;
        for(int i=1;i<=3;i++) {
            long due=MedicationFollowupPolicy.due(ignoredAt,i,Long.MAX_VALUE);
            if(due!=ignoredAt+i*30*minute)throw new AssertionError("Follow-up must be exactly half an hour apart");
        }
        if(MedicationFollowupPolicy.due(ignoredAt,4,Long.MAX_VALUE)!=Long.MAX_VALUE)throw new AssertionError("Fourth reminder forbidden");
        if(MedicationFollowupPolicy.due(ignoredAt,0,Long.MAX_VALUE)!=Long.MAX_VALUE)throw new AssertionError("Original alert must not count as a follow-up");
        if(MedicationFollowupPolicy.due(ignoredAt,2,ignoredAt+60*minute)!=Long.MAX_VALUE)throw new AssertionError("Stop at next regular medication time");
        if(MedicationFollowupPolicy.due(ignoredAt,1,ignoredAt+20*minute)!=Long.MAX_VALUE)throw new AssertionError("Never overlap next normal reminder");
        long nextIgnoredAt=ignoredAt+120*minute;
        if(MedicationFollowupPolicy.due(nextIgnoredAt,1,Long.MAX_VALUE)!=nextIgnoredAt+30*minute)throw new AssertionError("Next occurrence starts its own budget");
        System.out.println("MedicationFollowupPolicy: 8 cases passed");
    }
}
